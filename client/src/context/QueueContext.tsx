import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { Doctor, Slot, QueueEntry, QueueEventLog, Role, QueueState } from '../types/queue';
import { endLocalAdminSession } from '../data/doctorApplications';
import {
  apiRequest,
  clearAuthSession,
  getApiBase,
  getAuthToken,
  getStoredAuthUser,
  setStoredAuthUser,
  StoredAuthUser,
} from '../lib/api';

export type PageId =
  | 'home'
  | 'sign-in'
  | 'admin'
  | 'doctors'
  | 'booking'
  | 'live-queue'
  | 'doctor-dashboard'
  | 'receptionist'
  | 'waiting-room-tv'
  | 'my-tokens';

export type AuthStage = 'guest' | 'registered' | 'signed-in';

interface BookingPayload {
  doctorId: string;
  slotId: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  patientGender?: 'Male' | 'Female' | 'Other';
  reason?: string;
}

interface WalkInPayload {
  doctorId: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  patientGender?: 'Male' | 'Female' | 'Other';
  reason?: string;
  priority?: boolean;
}

interface ToastMessage {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'alert';
}

interface BootstrapPayload {
  doctors: Doctor[];
  slots: Slot[];
  entries: QueueEntry[];
  logs: QueueEventLog[];
  queueStates: Record<string, QueueState>;
}

interface QueueContextType {
  role: Role;
  setRole: (role: Role) => void;
  currentUser: StoredAuthUser | null;
  setCurrentUser: (user: StoredAuthUser | null) => void;
  signOut: () => void;
  activePage: PageId;
  navigateTo: (page: PageId, meta?: any) => void;
  navigationMeta: any;
  authStage: AuthStage;
  setAuthStage: (stage: AuthStage) => void;
  navigateWithAuth: (page: PageId) => void;
  goToDoctors: () => void;

  doctors: Doctor[];
  selectedDoctor: Doctor | null;
  setSelectedDoctorId: (id: string) => void;
  slots: Slot[];
  queueEntries: QueueEntry[];
  logs: QueueEventLog[];
  queueState: QueueState;
  refreshData: () => Promise<void>;

  // User active booking
  activeToken: string | null;
  userBookedToken: string | null;
  userTokens: QueueEntry[];
  userActiveEntry: QueueEntry | null;

  // Actions
  bookSlot: (payload: BookingPayload) => Promise<QueueEntry>;
  addWalkIn: (payload: WalkInPayload) => Promise<QueueEntry>;
  callNextPatient: (doctorId?: string) => Promise<void>;
  completeCurrentPatient: (doctorId?: string) => Promise<void>;
  skipPatient: (entryId: string) => Promise<void>;
  togglePauseQueue: (doctorId?: string) => Promise<void>;
  updateDoctorAvgTime: (doctorId: string, minutes: number) => Promise<void>;

  // Toast notifications
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  showToast: (title: string, message: string, type?: ToastMessage['type']) => void;
  playChime: () => void;
}

const QueueContext = createContext<QueueContextType | undefined>(undefined);

// Sound generator with Web Audio API (Clean medical turn chime)
export const playMedicalChime = () => {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now); // E5
    osc1.frequency.exponentialRampToValueAtTime(987.77, now + 0.15); // B5
    gain1.gain.setValueAtTime(0.2, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + 0.9);
  } catch {
    // Audio might be blocked without initial gesture
  }
};

const AUTH_STORAGE_KEY = 'mediqueue_auth_stage_v1';
const ROLE_STORAGE_KEY = 'mediqueue_role_v1';
const BOOKED_TOKEN_KEY = 'mediqueue_booked_token_v1';
const SELECTED_DOCTOR_KEY = 'mediqueue_selected_doctor_v1';
const BOOTSTRAP_CACHE_KEY = 'mediqueue_bootstrap_v1';
const PATIENT_TOKENS_CACHE_KEY = 'mediqueue_patient_tokens_v1';
const COMPLETED_ENTRY_NOTICE_KEY = 'mediqueue_completed_entry_notice_v1';

const validPages: PageId[] = [
  'home',
  'sign-in',
  'admin',
  'doctors',
  'booking',
  'live-queue',
  'doctor-dashboard',
  'receptionist',
  'waiting-room-tv',
  'my-tokens',
];

const getRouteFromLocation = (): { page: PageId; meta: Record<string, string> | null } => {
  try {
    const [pagePart, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
    const page = pagePart as PageId;
    const params = new URLSearchParams(query);
    const meta: Record<string, string> = {};
    for (const key of ['mode', 'role', 'doctorId', 'token']) {
      const value = params.get(key);
      if (value) meta[key] = value;
    }
    return {
      page: validPages.includes(page) ? page : 'home',
      meta: Object.keys(meta).length > 0 ? meta : null,
    };
  } catch {
    return { page: 'home', meta: null };
  }
};

const getHashForPage = (page: PageId, meta?: Record<string, unknown> | null): string => {
  const params = new URLSearchParams();
  if (page === 'sign-in') {
    if (meta?.mode === 'sign-up' || meta?.mode === 'sign-in') params.set('mode', meta.mode);
    if (meta?.role === 'DOCTOR' || meta?.role === 'PATIENT') params.set('role', meta.role);
  } else if (page === 'booking' && typeof meta?.doctorId === 'string') {
    params.set('doctorId', meta.doctorId);
  } else if (page === 'live-queue') {
    if (typeof meta?.token === 'string') params.set('token', meta.token);
    if (typeof meta?.doctorId === 'string') params.set('doctorId', meta.doctorId);
  }
  const query = params.toString();
  return `#/${page}${query ? `?${query}` : ''}`;
};

const getInitialRole = (): Role => {
  try {
    const stored = localStorage.getItem(ROLE_STORAGE_KEY);
    if (stored === 'PATIENT' || stored === 'DOCTOR' || stored === 'RECEPTIONIST' || stored === 'ADMIN') return stored;
  } catch {
    return 'PATIENT';
  }
  return 'PATIENT';
};

const getInitialAuthStage = (): AuthStage => {
  try {
    const stored = localStorage.getItem(AUTH_STORAGE_KEY);
    if (stored === 'registered' || stored === 'signed-in') {
      return stored;
    }
  } catch {
    return 'guest';
  }
  return 'guest';
};

const getInitialBookedToken = (): string | null => {
  try {
    return localStorage.getItem(BOOKED_TOKEN_KEY);
  } catch {
    return null;
  }
};

const getInitialSelectedDoctor = (): string => {
  try {
    return localStorage.getItem(SELECTED_DOCTOR_KEY) || '';
  } catch {
    return '';
  }
};

const getCachedBootstrap = (): BootstrapPayload => {
  try {
    const cached = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (cached) return JSON.parse(cached) as BootstrapPayload;
  } catch {
    // Keep the initial empty state if cached data is unavailable.
  }
  return { doctors: [], slots: [], entries: [], logs: [], queueStates: {} };
};

const getCachedPatientTokens = (): QueueEntry[] => {
  try {
    const cached = localStorage.getItem(PATIENT_TOKENS_CACHE_KEY);
    return cached ? (JSON.parse(cached) as QueueEntry[]) : [];
  } catch {
    return [];
  }
};

export const QueueProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRoleState] = useState<Role>(getInitialRole);
  const [currentUser, setCurrentUserState] = useState<StoredAuthUser | null>(getStoredAuthUser);
  const [activePage, setActivePage] = useState<PageId>(() => getRouteFromLocation().page);
  const [navigationMeta, setNavigationMeta] = useState<any>(() => getRouteFromLocation().meta);
  const [authStage, setAuthStageState] = useState<AuthStage>(getInitialAuthStage);
  const cachedBootstrap = getCachedBootstrap();
  const roleRef = useRef(role);
  const authStageRef = useRef(authStage);
  roleRef.current = role;
  authStageRef.current = authStage;

  const [doctors, setDoctors] = useState<Doctor[]>(cachedBootstrap.doctors);
  const [selectedDoctorId, setSelectedDoctorIdState] = useState<string>(getInitialSelectedDoctor);
  const [slots, setSlots] = useState<Slot[]>(cachedBootstrap.slots);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>(cachedBootstrap.entries);
  const [queueStates, setQueueStates] = useState<Record<string, QueueState>>(cachedBootstrap.queueStates);
  const [activeToken, setActiveToken] = useState<string | null>(getInitialBookedToken);
  const [userBookedToken, setUserBookedToken] = useState<string | null>(getInitialBookedToken);
  const [patientTokens, setPatientTokens] = useState<QueueEntry[]>(getCachedPatientTokens);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [logs, setLogs] = useState<QueueEventLog[]>(cachedBootstrap.logs);

  const selectedDoctor = doctors.find(d => d.id === selectedDoctorId) ?? doctors[0] ?? null;
  const queueState: QueueState = (selectedDoctor && queueStates[selectedDoctor.id]) || 'ACTIVE';

  const showToast = useCallback((title: string, message: string, type: ToastMessage['type'] = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev.slice(-3), { id, title, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const applyBootstrap = useCallback((data: BootstrapPayload) => {
    setDoctors(data.doctors || []);
    setSlots(data.slots || []);
    setQueueEntries(data.entries || []);
    setLogs(data.logs || []);
    setQueueStates(data.queueStates || {});
    try {
      localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
    } catch {
      // Keep the live state in memory when storage is unavailable.
    }
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const res = await apiRequest<{ success: boolean; data: BootstrapPayload }>('/api/v1/bootstrap');
      if (res.success && res.data) {
        applyBootstrap(res.data);
      }

      if (getAuthToken() && roleRef.current === 'PATIENT') {
        const tokenRes = await apiRequest<{ success: boolean; data: QueueEntry[] }>('/api/v1/patients/me/tokens');
        if (tokenRes.success) {
          const tokens = tokenRes.data || [];
          setPatientTokens(tokens);
          try {
            localStorage.setItem(PATIENT_TOKENS_CACHE_KEY, JSON.stringify(tokens));
          } catch {
            // Keep patient tokens in memory when storage is unavailable.
          }
          const latestActive = tokens.find(
            (e) => e.status === 'WAITING' || e.status === 'CALLED' || e.status === 'IN_PROGRESS'
          );
          if (latestActive) {
            setActiveToken(latestActive.token);
            setUserBookedToken(latestActive.token);
          }
        }
      }
    } catch {
      // Backend or Supabase may not be configured yet; leave state gracefully empty
    }
  }, [applyBootstrap]);

  // Initial hydration + session restore + Socket.IO real-time sync
  useEffect(() => {
    let mounted = true;
    let socket: Socket | null = null;

    const init = async () => {
      const token = getAuthToken();
      if (token) {
        try {
          const me = await apiRequest<{ success: boolean; role: Role; doctorId?: string; user: any }>('/api/v1/auth/me');
          if (mounted && me.success) {
            const authUser: StoredAuthUser = {
              id: me.user.id,
              fullName: me.user.fullName,
              name: me.user.name,
              email: me.user.email,
              phone: me.user.phone,
              state: me.user.state,
              city: me.user.city,
              role: me.role as StoredAuthUser['role'],
              doctorId: me.doctorId,
            };
            setCurrentUserState(authUser);
            setStoredAuthUser(authUser);
            setRoleState(me.role);
            roleRef.current = me.role;
            setAuthStageState('signed-in');
            authStageRef.current = 'signed-in';
            if (me.role === 'DOCTOR' && me.doctorId) {
              setSelectedDoctorIdState(me.doctorId);
              try {
                localStorage.setItem(SELECTED_DOCTOR_KEY, me.doctorId);
              } catch {
                // Keep the selection in memory when storage is unavailable.
              }
            }
          }
        } catch {
          if (mounted) {
            clearAuthSession();
            setCurrentUserState(null);
            setAuthStageState('guest');
            setRoleState('PATIENT');
            localStorage.removeItem(AUTH_STORAGE_KEY);
            localStorage.removeItem(ROLE_STORAGE_KEY);
          }
        }
      }

      if (mounted) {
        await refreshData();
      }
    };

    init();

    socket = io(getApiBase(), {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    socket.on('queue:bootstrap', (data: BootstrapPayload) => {
      if (mounted && data) {
        applyBootstrap(data);
      }
    });

    return () => {
      mounted = false;
      socket?.disconnect();
    };
  }, [applyBootstrap, refreshData]);

  useEffect(() => {
    const syncPageFromLocation = () => {
      const { page, meta } = getRouteFromLocation();
      setActivePage(page);
      setNavigationMeta(meta);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('hashchange', syncPageFromLocation);
    syncPageFromLocation();
    return () => window.removeEventListener('hashchange', syncPageFromLocation);
  }, []);

  const setCurrentUser = useCallback((user: StoredAuthUser | null) => {
    setCurrentUserState(user);
    setStoredAuthUser(user);
  }, []);

  const setSelectedDoctorId = useCallback((id: string) => {
    setSelectedDoctorIdState(id);
    try {
      localStorage.setItem(SELECTED_DOCTOR_KEY, id);
    } catch {
      // Keep the selection in memory when storage is unavailable.
    }
  }, []);

  const setActivePageAndLocation = useCallback((page: PageId, meta?: any) => {
    setActivePage(page);
    setNavigationMeta(meta ?? null);
    const nextHash = getHashForPage(page, meta);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateTo = useCallback((page: PageId, meta?: any) => {
    const requiredRole =
      page === 'doctors' || page === 'booking' || page === 'live-queue' || page === 'my-tokens'
        ? 'PATIENT'
        : page === 'doctor-dashboard' || page === 'receptionist'
          ? 'DOCTOR'
          : null;

    if (authStageRef.current === 'signed-in' && page === 'sign-in') {
      setActivePageAndLocation(roleRef.current === 'ADMIN' ? 'admin' : roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      return;
    }

    if (authStageRef.current === 'signed-in' && page === 'admin' && roleRef.current !== 'ADMIN') {
      setActivePageAndLocation(roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      return;
    }

    if (requiredRole && authStageRef.current === 'signed-in' && roleRef.current !== requiredRole) {
      setActivePageAndLocation(roleRef.current === 'ADMIN' ? 'admin' : roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      return;
    }

    if (requiredRole && authStageRef.current !== 'signed-in') {
      setActivePageAndLocation('sign-in', { mode: 'sign-in', role: requiredRole });
      return;
    }

    setActivePageAndLocation(page, meta);
  }, [setActivePageAndLocation]);

  const handledCompletionRef = useRef<string | null>(null);
  useEffect(() => {
    if (role !== 'PATIENT' || authStage !== 'signed-in' || !activeToken) return;

    const completedEntry = queueEntries.find(
      (entry) => entry.token === activeToken && entry.status === 'COMPLETED'
    );
    if (!completedEntry || handledCompletionRef.current === completedEntry.id) return;

    let shouldShowNotice = true;
    try {
      if (localStorage.getItem(COMPLETED_ENTRY_NOTICE_KEY) === completedEntry.id) {
        shouldShowNotice = false;
      } else {
        localStorage.setItem(COMPLETED_ENTRY_NOTICE_KEY, completedEntry.id);
      }
      localStorage.removeItem(BOOKED_TOKEN_KEY);
    } catch {
      // Continue with the in-memory completion notice when storage is unavailable.
    }

    handledCompletionRef.current = completedEntry.id;
    setPatientTokens((tokens) => {
      const updatedTokens = tokens.map((token) =>
        token.id === completedEntry.id ? { ...token, status: 'COMPLETED' as const } : token
      );
      try {
        localStorage.setItem(PATIENT_TOKENS_CACHE_KEY, JSON.stringify(updatedTokens));
      } catch {
        // Keep the updated token in memory when storage is unavailable.
      }
      return updatedTokens;
    });
    setActiveToken(null);
    setUserBookedToken(null);
    if (shouldShowNotice) {
      showToast(
        'Congratulations!',
        'Your consultation is complete. You can now select another doctor.',
        'success'
      );
    }
    navigateTo('doctors');
  }, [activeToken, authStage, navigateTo, queueEntries, role, showToast]);

  const setAuthStage = useCallback((stage: AuthStage) => {
    authStageRef.current = stage;
    setAuthStageState(stage);
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, stage);
    } catch {
      return;
    }
  }, []);

  const goToDoctors = useCallback(() => {
    navigateTo('doctors');
  }, [navigateTo]);

  const navigateWithAuth = useCallback((page: PageId) => {
    const isRoleGatedPage =
      page === 'doctors' || page === 'live-queue' || page === 'my-tokens' ||
      page === 'doctor-dashboard' || page === 'receptionist';

    if (isRoleGatedPage || page === 'home' || page === 'waiting-room-tv') {
      navigateTo(page);
      return;
    }

    navigateTo('sign-in', {
      mode: authStageRef.current === 'guest' ? 'sign-up' : 'sign-in',
      role: 'PATIENT',
    });
  }, [navigateTo]);

  const setRole = useCallback((newRole: Role) => {
    roleRef.current = newRole;
    setRoleState(newRole);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, newRole);
    } catch {
      // Continue with the in-memory session when storage is unavailable.
    }
    if (newRole === 'DOCTOR') {
      setActivePageAndLocation('doctor-dashboard');
    } else if (newRole === 'RECEPTIONIST') {
      setActivePageAndLocation('receptionist');
    } else if (newRole === 'ADMIN') {
      setActivePageAndLocation('admin');
    } else {
      if (activePage === 'doctor-dashboard' || activePage === 'receptionist') {
        setActivePageAndLocation('doctors');
      }
    }
  }, [activePage, setActivePageAndLocation]);

  const signOut = useCallback(() => {
    roleRef.current = 'PATIENT';
    authStageRef.current = 'guest';
    setRoleState('PATIENT');
    setAuthStageState('guest');
    setCurrentUserState(null);
    setPatientTokens([]);
    setActiveToken(null);
    setUserBookedToken(null);
    endLocalAdminSession();
    clearAuthSession();
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(ROLE_STORAGE_KEY);
      localStorage.removeItem(BOOKED_TOKEN_KEY);
      localStorage.removeItem(SELECTED_DOCTOR_KEY);
      localStorage.removeItem(PATIENT_TOKENS_CACHE_KEY);
    } catch {
      // The current app session is still cleared in memory.
    }
    setActivePageAndLocation('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setActivePageAndLocation]);

  // Book an appointment slot via Supabase backend
  const bookSlot = async (payload: BookingPayload): Promise<QueueEntry> => {
    const doctor = doctors.find(d => d.id === payload.doctorId);
    const slot = slots.find(s => s.id === payload.slotId);
    if (!doctor || !slot) throw new Error('Select an available doctor and appointment slot.');

    const res = await apiRequest<{ success: boolean; booking: { entry: QueueEntry; token: string } }>(
      '/api/v1/bookings',
      {
        method: 'POST',
        body: JSON.stringify({
          slotId: payload.slotId,
          doctorId: payload.doctorId,
          patientName: payload.patientName,
          patientPhone: payload.patientPhone,
          patientAge: payload.patientAge,
          patientGender: payload.patientGender,
          reason: payload.reason,
        }),
      }
    );

    const newEntry = res.booking.entry;
    setActiveToken(newEntry.token);
    setUserBookedToken(newEntry.token);
    try {
      localStorage.setItem(BOOKED_TOKEN_KEY, newEntry.token);
    } catch {
      // Ignore storage error
    }

    await refreshData();
    showToast('Booking Confirmed!', `Digital Token ${newEntry.token} generated. Welcome to the live queue!`, 'success');
    return newEntry;
  };

  // Receptionist adds walk-in patient via Supabase backend
  const addWalkIn = async (payload: WalkInPayload): Promise<QueueEntry> => {
    const targetDocId = payload.doctorId || selectedDoctor?.id;
    if (!targetDocId) throw new Error('Select a doctor first.');

    const res = await apiRequest<{ success: boolean; entry: QueueEntry }>(
      `/api/v1/queues/${targetDocId}/walk-ins`,
      {
        method: 'POST',
        body: JSON.stringify({
          patientName: payload.patientName,
          patientPhone: payload.patientPhone,
          patientAge: payload.patientAge,
          patientGender: payload.patientGender,
          reason: payload.reason || 'General Consultation',
          priority: payload.priority,
        }),
      }
    );

    await refreshData();
    showToast('Walk-in Token Created', `Token ${res.entry.token} added to live queue.`, 'info');
    return res.entry;
  };

  // Call Next Patient (Doctor action)
  const callNextPatient = async (doctorId: string = selectedDoctor?.id || '') => {
    const doctor = doctors.find(d => d.id === doctorId);
    if (!doctor) return;

    try {
      const res = await apiRequest<{ success: boolean; entry?: QueueEntry; error?: string }>(
        `/api/v1/queues/${doctorId}/call-next`,
        { method: 'POST' }
      );
      if (res.success && res.entry) {
        playMedicalChime();
        showToast(
          '🔔 Patient Called!',
          `Token ${res.entry.token} (${res.entry.patientName}) called into ${doctor.roomNumber}`,
          'alert'
        );
      }
      await refreshData();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No more waiting patients in this queue.';
      showToast('Queue Notice', message, 'info');
    }
  };

  // Complete current consultation
  const completeCurrentPatient = async (doctorId: string = selectedDoctor?.id || '') => {
    if (!doctorId) return;
    try {
      await apiRequest(`/api/v1/queues/${doctorId}/complete-current`, { method: 'POST' });
      await refreshData();
      showToast('Consultation Complete', 'Current consultation marked completed.', 'success');
    } catch (err) {
      showToast('Error', err instanceof Error ? err.message : 'Could not complete consultation.', 'warning');
    }
  };

  // Skip Patient (No-show)
  const skipPatient = async (entryId: string) => {
    try {
      const res = await apiRequest<{ success: boolean; token?: string }>(`/api/v1/entries/${entryId}/skip`, {
        method: 'POST',
      });
      await refreshData();
      showToast('Patient Skipped', `Token ${res.token || ''} marked as absent / skipped.`, 'warning');
    } catch (err) {
      showToast('Error', err instanceof Error ? err.message : 'Could not skip patient.', 'warning');
    }
  };

  // Toggle Pause/Resume Queue
  const togglePauseQueue = async (doctorId: string = selectedDoctor?.id || '') => {
    const doctor = doctors.find(d => d.id === doctorId);
    if (!doctor) return;
    const current = queueStates[doctorId] || 'ACTIVE';
    const nextPaused = current === 'ACTIVE';

    try {
      await apiRequest(`/api/v1/queues/${doctorId}/pause`, {
        method: 'POST',
        body: JSON.stringify({ paused: nextPaused }),
      });
      await refreshData();
      showToast(
        nextPaused ? '⏸ Queue Paused' : '▶ Queue Resumed',
        nextPaused
          ? `Queue temporarily paused by ${doctor.name}. Consultations on hold.`
          : `Queue resumed by ${doctor.name}. Consultations in progress.`,
        nextPaused ? 'warning' : 'success'
      );
    } catch (err) {
      showToast('Error', err instanceof Error ? err.message : 'Could not update queue state.', 'warning');
    }
  };

  // Dynamic ETA reconfiguration: update doctor's avg consultation time
  const updateDoctorAvgTime = async (doctorId: string, minutes: number) => {
    try {
      await apiRequest(`/api/v1/doctors/${doctorId}/avg-time`, {
        method: 'PATCH',
        body: JSON.stringify({ minutes }),
      });
      await refreshData();
      showToast(
        'ETA Recalculated Dynamically',
        `Average consultation time set to ${minutes} mins. All patient wait-times updated.`,
        'info'
      );
    } catch (err) {
      showToast('Error', err instanceof Error ? err.message : 'Could not update consultation time.', 'warning');
    }
  };

  const userActiveEntry = queueEntries.find(e => e.token === activeToken) || null;
  const userTokens = patientTokens.length > 0
    ? patientTokens.map((token) => queueEntries.find((entry) => entry.token === token.token) ?? token)
    : userBookedToken
      ? queueEntries.filter(e => e.token === userBookedToken)
      : [];

  return (
    <QueueContext.Provider
      value={{
        role,
        setRole,
        currentUser,
        setCurrentUser,
        signOut,
        activePage,
        navigateTo,
        navigationMeta,
        authStage,
        setAuthStage,
        navigateWithAuth,
        goToDoctors,
        doctors,
        selectedDoctor,
        setSelectedDoctorId,
        slots,
        queueEntries,
        logs,
        queueState,
        refreshData,
        activeToken,
        userBookedToken,
        userTokens,
        userActiveEntry,
        bookSlot,
        addWalkIn,
        callNextPatient,
        completeCurrentPatient,
        skipPatient,
        togglePauseQueue,
        updateDoctorAvgTime,
        toasts,
        dismissToast,
        showToast,
        playChime: playMedicalChime
      }}
    >
      {children}
    </QueueContext.Provider>
  );
};

export const useQueue = () => {
  const context = useContext(QueueContext);
  if (!context) {
    throw new Error('useQueue must be used within a QueueProvider');
  }
  return context;
};
