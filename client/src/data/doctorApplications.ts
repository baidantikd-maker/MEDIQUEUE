import {
  apiRequest,
  clearAuthSession,
  getAuthToken,
  getStoredAuthUser,
  setAuthToken,
  setStoredAuthUser,
} from '../lib/api';

export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type PracticeType = 'hospital' | 'clinic' | 'both';

export interface DoctorApplication {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  city: string;
  registrationNumber: string;
  practiceType: PracticeType;
  hospitalName: string;
  clinicName: string;
  specialization?: string;
  department?: string;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt?: string | null;
}

export interface AdminOverviewData {
  counts: {
    admins: number;
    patients: number;
    doctors: number;
    pendingApplications: number;
  };
  admins: Array<{ id: string; fullName: string; email: string; state: string; city: string; createdAt: string }>;
  patients: Array<{ id: string; fullName: string; email: string; phone: string; state: string; city: string; createdAt: string }>;
  doctors: Array<{ id: string; name: string; email: string; specialization: string; clinic: string; city: string; state: string }>;
  applications: DoctorApplication[];
}

export async function createDoctorApplication(
  application: Omit<DoctorApplication, 'id' | 'status' | 'submittedAt'>,
  password: string
): Promise<{ ok: boolean; message: string; application?: DoctorApplication }> {
  try {
    const res = await apiRequest<{ success: boolean; message: string; application: DoctorApplication }>(
      '/api/v1/auth/doctor/signup',
      {
        method: 'POST',
        body: JSON.stringify({ ...application, password }),
      }
    );
    return { ok: true, message: res.message, application: res.application };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Could not submit doctor application.',
    };
  }
}

export async function signInDoctorAccount(
  email: string,
  password: string,
  state: string,
  city: string
): Promise<{ ok: boolean; message: string; doctorId?: string; user?: any }> {
  try {
    const res = await apiRequest<{
      success: boolean;
      token: string;
      doctorId: string;
      user: any;
      message: string;
    }>('/api/v1/auth/doctor/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password, state, city }),
    });
    setAuthToken(res.token);
    setStoredAuthUser({
      id: res.user.id,
      name: res.user.name,
      email: res.user.email,
      phone: res.user.phone,
      state: res.user.state,
      city: res.user.city,
      role: 'DOCTOR',
      doctorId: res.doctorId,
    });
    return { ok: true, message: res.message, doctorId: res.doctorId, user: res.user };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Doctor sign-in failed.',
    };
  }
}

export async function fetchDoctorApplications(): Promise<DoctorApplication[]> {
  const res = await apiRequest<{ success: boolean; data: DoctorApplication[] }>('/api/v1/admin/applications');
  return res.data || [];
}

export async function fetchAdminOverview(): Promise<AdminOverviewData> {
  const res = await apiRequest<{ success: boolean; data: AdminOverviewData }>('/api/v1/admin/overview');
  return res.data;
}

export async function updateDoctorApplicationStatus(
  id: string,
  status: Exclude<ApplicationStatus, 'PENDING'>
): Promise<DoctorApplication[]> {
  await apiRequest(`/api/v1/admin/applications/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return fetchDoctorApplications();
}

export async function createLocalAdmin(
  fullName: string,
  email: string,
  password: string,
  state: string,
  city: string
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await apiRequest<{ success: boolean; token: string; user: any; message: string }>(
      '/api/v1/auth/admin/signup',
      {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, state, city }),
      }
    );
    setAuthToken(res.token);
    setStoredAuthUser({
      id: res.user.id,
      fullName: res.user.fullName,
      email: res.user.email,
      state: res.user.state,
      city: res.user.city,
      role: 'ADMIN',
    });
    return { ok: true, message: res.message };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Could not create admin account.',
    };
  }
}

export async function signInLocalAdmin(
  email: string,
  password: string,
  state: string,
  city: string
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await apiRequest<{ success: boolean; token: string; user: any; message: string }>(
      '/api/v1/auth/admin/signin',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, state, city }),
      }
    );
    setAuthToken(res.token);
    setStoredAuthUser({
      id: res.user.id,
      fullName: res.user.fullName,
      email: res.user.email,
      state: res.user.state,
      city: res.user.city,
      role: 'ADMIN',
    });
    return { ok: true, message: res.message };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Admin sign-in failed.',
    };
  }
}

export function getLocalAdminSession(): string | null {
  const token = getAuthToken();
  const user = getStoredAuthUser();
  if (token && user?.role === 'ADMIN') {
    return user.email;
  }
  return null;
}

export function endLocalAdminSession() {
  const user = getStoredAuthUser();
  if (user?.role === 'ADMIN') {
    clearAuthSession();
  }
}
