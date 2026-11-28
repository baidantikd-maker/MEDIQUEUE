import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Doctor, Slot, QueueEntry, QueueEventLog, Role, QueueState } from '../types/queue';
import { endLocalAdminSession } from '../data/doctorApplications';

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

interface QueueContextType {
  role: Role;
  setRole: (role: Role) => void;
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
  
  // User active booking
  activeToken: string | null;
  userBookedToken: string | null;
  userTokens: QueueEntry[];
  userActiveEntry: QueueEntry | null;
  
  // Actions
  bookSlot: (payload: BookingPayload) => Promise<QueueEntry>;
  addWalkIn: (payload: WalkInPayload) => QueueEntry;
  callNextPatient: (doctorId?: string) => void;
  completeCurrentPatient: (doctorId?: string) => void;
  skipPatient: (entryId: string) => void;
  togglePauseQueue: (doctorId?: string) => void;
  updateDoctorAvgTime: (doctorId: string, minutes: number) => void;
  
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
    
    // Primary harmonic chime (Two pleasant bells: E5 -> B5)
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
  } catch (e) {
    // Audio might be blocked without initial gesture
  }
};

const AUTH_STORAGE_KEY = 'mediqueue_auth_stage_v1';
const ROLE_STORAGE_KEY = 'mediqueue_role_v1';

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

export const QueueProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRoleState] = useState<Role>(getInitialRole);
  const [activePage, setActivePage] = useState<PageId>('home');
  const [navigationMeta, setNavigationMeta] = useState<any>(null);
  const [authStage, setAuthStageState] = useState<AuthStage>(getInitialAuthStage);
  const roleRef = useRef(role);
  const authStageRef = useRef(authStage);
  roleRef.current = role;
  authStageRef.current = authStage;

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctorId, setSelectedDoctorIdState] = useState<string>('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [queueState, setQueueState] = useState<QueueState>('ACTIVE');
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [userBookedToken, setUserBookedToken] = useState<string | null>(null);
  
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [logs, setLogs] = useState<QueueEventLog[]>([]);

  const selectedDoctor = doctors.find(d => d.id === selectedDoctorId) ?? doctors[0] ?? null;

  // Helper to re-calculate queue positions and ETAs according to PRD:
  // ETA = Patients Ahead × Average Consultation Duration
  const recalculateQueue = useCallback((entries: QueueEntry[], currentDoctors: Doctor[]): QueueEntry[] => {
    return entries.map(entry => {
      const doc = currentDoctors.find(d => d.id === entry.doctorId);
      const avgMinutes = doc?.avgConsultationMinutes ?? 0;

      if (entry.status === 'COMPLETED' || entry.status === 'SKIPPED' || entry.status === 'CANCELLED') {
        return {
          ...entry,
          position: 0,
          patientsAhead: 0,
          estimatedWaitMinutes: 0
        };
      }

      if (entry.status === 'IN_PROGRESS') {
        return {
          ...entry,
          position: 0,
          patientsAhead: 0,
          estimatedWaitMinutes: 0
        };
      }

      // Count waiting or called patients ahead in same doctor's queue
      const doctorEntries = entries.filter(e => e.doctorId === entry.doctorId);
      const activeWaiting = doctorEntries.filter(e => e.status === 'WAITING' || e.status === 'CALLED');
      const indexInWaiting = activeWaiting.findIndex(e => e.id === entry.id);

      if (indexInWaiting === -1) {
        return entry;
      }

      const position = indexInWaiting + 1;
      const patientsAhead = indexInWaiting;
      const estimatedWaitMinutes = patientsAhead * avgMinutes;

      return {
        ...entry,
        position,
        patientsAhead,
        estimatedWaitMinutes
      };
    });
  }, []);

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

  const navigateTo = useCallback((page: PageId, meta?: any) => {
    const requiredRole =
      page === 'doctors' || page === 'booking' || page === 'live-queue' || page === 'my-tokens'
        ? 'PATIENT'
        : page === 'doctor-dashboard' || page === 'receptionist'
          ? 'DOCTOR'
          : null;

    if (authStageRef.current === 'signed-in' && page === 'sign-in') {
      setActivePage(roleRef.current === 'ADMIN' ? 'admin' : roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      setNavigationMeta(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (authStageRef.current === 'signed-in' && page === 'admin' && roleRef.current !== 'ADMIN') {
      setActivePage(roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      setNavigationMeta(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (requiredRole && authStageRef.current === 'signed-in' && roleRef.current !== requiredRole) {
      setActivePage(roleRef.current === 'ADMIN' ? 'admin' : roleRef.current === 'DOCTOR' ? 'doctor-dashboard' : 'doctors');
      setNavigationMeta(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (requiredRole && authStageRef.current !== 'signed-in') {
      setActivePage('sign-in');
      setNavigationMeta({ mode: 'sign-in', role: requiredRole });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setActivePage(page);
    setNavigationMeta(meta ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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
      setActivePage('doctor-dashboard');
    } else if (newRole === 'RECEPTIONIST') {
      setActivePage('receptionist');
    } else {
      if (activePage === 'doctor-dashboard' || activePage === 'receptionist') {
        setActivePage('doctors');
      }
    }
  }, [activePage]);

  const signOut = useCallback(() => {
    roleRef.current = 'PATIENT';
    authStageRef.current = 'guest';
    setRoleState('PATIENT');
    setAuthStageState('guest');
    setActivePage('home');
    setNavigationMeta(null);
    endLocalAdminSession();
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(ROLE_STORAGE_KEY);
    } catch {
      // The current app session is still cleared in memory.
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Book an appointment slot
  const bookSlot = async (payload: BookingPayload): Promise<QueueEntry> => {
    const doctor = doctors.find(d => d.id === payload.doctorId);
    const slot = slots.find(s => s.id === payload.slotId);
    if (!doctor || !slot) throw new Error('Select an available doctor and appointment slot.');

    // Generate the next available sequential booking token.
    const usedTokens = new Set(queueEntries.map(e => e.token));
    const highestToken = Math.max(
      0,
      ...queueEntries.map(e => Number(e.token.replace(/^A-/, ''))).filter(n => Number.isFinite(n))
    );
    let nextNum = highestToken + 1;
    let token = `A-${String(nextNum).padStart(3, '0')}`;
    while (usedTokens.has(token)) {
      nextNum += 1;
      token = `A-${String(nextNum).padStart(3, '0')}`;
    }

    const newEntry: QueueEntry = {
      id: `q-${Date.now()}`,
      token,
      patientName: payload.patientName,
      patientPhone: payload.patientPhone,
      patientAge: payload.patientAge,
      patientGender: payload.patientGender,
      reason: payload.reason,
      doctorId: payload.doctorId,
      slotId: payload.slotId,
      slotTime: slot.time,
      entryType: 'BOOKED',
      position: 1,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      status: 'WAITING',
      joinedAt: new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date()),
    };

    // Decrement slot capacity
    setSlots(prev => prev.map(s => {
      if (s.id === payload.slotId) {
        const newBooked = s.bookedCount + 1;
        return {
          ...s,
          bookedCount: newBooked,
          status: newBooked >= s.capacity ? 'FULL' : newBooked >= s.capacity - 1 ? 'ALMOST_FULL' : 'AVAILABLE'
        };
      }
      return s;
    }));

    // Update doctor remaining slots
    setDoctors(prev => prev.map(d => {
      if (d.id === payload.doctorId) {
        return { ...d, remainingSlots: Math.max(0, d.remainingSlots - 1) };
      }
      return d;
    }));

    const updatedQueue = recalculateQueue([...queueEntries, newEntry], doctors);
    setQueueEntries(updatedQueue);
    setActiveToken(token);
    setUserBookedToken(token);

    const log: QueueEventLog = {
      id: `log-${Date.now()}`,
      timestamp: newEntry.joinedAt,
      message: `Token ${token} booked by ${payload.patientName} for ${doctor.name}`,
      type: 'info',
      token
    };
    setLogs(prev => [log, ...prev]);

    showToast('Booking Confirmed!', `Digital Token ${token} generated. Welcome to the live queue!`, 'success');
    return newEntry;
  };

  // Receptionist adds walk-in patient
  const addWalkIn = (payload: WalkInPayload): QueueEntry => {
    const existingWalkIns = queueEntries.filter(e => e.entryType === 'WALK_IN');
    const token = `W-${String(existingWalkIns.length + 1).padStart(3, '0')}`;

    const newEntry: QueueEntry = {
      id: `q-${Date.now()}`,
      token,
      patientName: `${payload.patientName} (Walk-in)`,
      patientPhone: payload.patientPhone,
      patientAge: payload.patientAge,
      patientGender: payload.patientGender,
      reason: payload.reason || 'General Consultation',
      doctorId: payload.doctorId,
      slotTime: 'Walk-in Queue',
      entryType: 'WALK_IN',
      position: 1,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      status: 'WAITING',
      joinedAt: new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date())
    };

    let newQueue: QueueEntry[];
    if (payload.priority) {
      // Priority insert right behind currently active patient
      const inProgressIdx = queueEntries.findIndex(e => e.status === 'IN_PROGRESS' || e.status === 'CALLED');
      const insertAt = inProgressIdx >= 0 ? inProgressIdx + 1 : 0;
      newQueue = [...queueEntries];
      newQueue.splice(insertAt, 0, newEntry);
    } else {
      newQueue = [...queueEntries, newEntry];
    }

    const updated = recalculateQueue(newQueue, doctors);
    setQueueEntries(updated);

    const log: QueueEventLog = {
      id: `log-${Date.now()}`,
      timestamp: newEntry.joinedAt,
      message: `Walk-in token ${token} issued to ${payload.patientName}`,
      type: 'walkin',
      token
    };
    setLogs(prev => [log, ...prev]);

    showToast('Walk-in Token Created', `Token ${token} added to live queue.`, 'info');
    return newEntry;
  };

  // Call Next Patient (Doctor action)
  const callNextPatient = (doctorId: string = selectedDoctorId) => {
    const doctor = doctors.find(d => d.id === doctorId);
    if (!doctor) return;
    const timeStr = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());

    setQueueEntries(prev => {
      // Find current in progress or called patient to mark completed
      const nextQueue = prev.map(entry => {
        if (entry.doctorId === doctorId && (entry.status === 'IN_PROGRESS' || entry.status === 'CALLED')) {
          return {
            ...entry,
            status: 'COMPLETED' as const,
            completedAt: timeStr
          };
        }
        return entry;
      });

      // Find first WAITING patient for this doctor
      const nextWaitingIndex = nextQueue.findIndex(e => e.doctorId === doctorId && e.status === 'WAITING');

      if (nextWaitingIndex !== -1) {
        nextQueue[nextWaitingIndex] = {
          ...nextQueue[nextWaitingIndex],
          status: 'CALLED',
          calledAt: timeStr
        };

        const calledToken = nextQueue[nextWaitingIndex].token;
        const patientName = nextQueue[nextWaitingIndex].patientName;

        // Play alert chime
        playMedicalChime();

        // Turn Alert Notification
        showToast(
          '🔔 Patient Called!',
          `Token ${calledToken} (${patientName}) called into ${doctor.roomNumber}`,
          'alert'
        );

        setLogs(l => [
          {
            id: `log-${Date.now()}`,
            timestamp: timeStr,
            message: `Token ${calledToken} called into ${doctor.roomNumber}`,
            type: 'call',
            token: calledToken
          },
          ...l
        ]);
      } else {
        showToast('Queue Clear', 'No more waiting patients in this queue.', 'info');
      }

      return recalculateQueue(nextQueue, doctors);
    });
  };

  // Complete current consultation
  const completeCurrentPatient = (doctorId: string = selectedDoctorId) => {
    const timeStr = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());

    setQueueEntries(prev => {
      let completedToken = '';
      const updated = prev.map(e => {
        if (e.doctorId === doctorId && (e.status === 'IN_PROGRESS' || e.status === 'CALLED')) {
          completedToken = e.token;
          return {
            ...e,
            status: 'COMPLETED' as const,
            completedAt: timeStr
          };
        }
        return e;
      });

      if (completedToken) {
        showToast('Consultation Complete', `Token ${completedToken} marked completed.`, 'success');
        setLogs(l => [
          {
            id: `log-${Date.now()}`,
            timestamp: timeStr,
            message: `Consultation completed for Token ${completedToken}`,
            type: 'complete',
            token: completedToken
          },
          ...l
        ]);
      }
      return recalculateQueue(updated, doctors);
    });
  };

  // Skip Patient (No-show)
  const skipPatient = (entryId: string) => {
    const timeStr = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());

    setQueueEntries(prev => {
      let skippedToken = '';
      const updated = prev.map(e => {
        if (e.id === entryId) {
          skippedToken = e.token;
          return {
            ...e,
            status: 'SKIPPED' as const,
            completedAt: timeStr
          };
        }
        return e;
      });

      showToast('Patient Skipped', `Token ${skippedToken} marked as absent / skipped.`, 'warning');
      setLogs(l => [
        {
          id: `log-${Date.now()}`,
          timestamp: timeStr,
          message: `Token ${skippedToken} skipped by doctor.`,
          type: 'skip',
          token: skippedToken
        },
        ...l
      ]);

      return recalculateQueue(updated, doctors);
    });
  };

  // Toggle Pause/Resume Queue
  const togglePauseQueue = (doctorId: string = selectedDoctorId) => {
    const doctor = doctors.find(d => d.id === doctorId);
    if (!doctor) return;
    const newState = queueState === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setQueueState(newState);

    const timeStr = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
    const msg = newState === 'PAUSED' 
      ? `Queue temporarily paused by ${doctor.name}. Consultations on hold.`
      : `Queue resumed by ${doctor.name}. Consultations in progress.`;

    showToast(
      newState === 'PAUSED' ? '⏸ Queue Paused' : '▶ Queue Resumed',
      msg,
      newState === 'PAUSED' ? 'warning' : 'success'
    );

    setLogs(l => [
      {
        id: `log-${Date.now()}`,
        timestamp: timeStr,
        message: msg,
        type: 'pause'
      },
      ...l
    ]);
  };

  // Dynamic ETA reconfiguration: update doctor's avg consultation time
  const updateDoctorAvgTime = (doctorId: string, minutes: number) => {
    setDoctors(prev => {
      const updated = prev.map(d => d.id === doctorId ? { ...d, avgConsultationMinutes: minutes } : d);
      setQueueEntries(q => recalculateQueue(q, updated));
      return updated;
    });

    showToast(
      'ETA Recalculated Dynamically',
      `Average consultation time set to ${minutes} mins. All patient wait-times updated.`,
      'info'
    );
  };

  // Check user active entry
  const userActiveEntry = queueEntries.find(e => e.token === activeToken) || null;
  const userTokens = userBookedToken
    ? queueEntries.filter(e => e.token === userBookedToken)
    : [];

  return (
    <QueueContext.Provider
      value={{
        role,
        setRole,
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
        setSelectedDoctorId: setSelectedDoctorIdState,
        slots,
        queueEntries,
        logs,
        queueState,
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
