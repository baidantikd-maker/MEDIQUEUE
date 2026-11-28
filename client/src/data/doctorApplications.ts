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
  passwordDigest: string;
  practiceType: PracticeType;
  hospitalName: string;
  clinicName: string;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt?: string;
}

export interface LocalAdminAccount {
  fullName: string;
  email: string;
  state: string;
  city: string;
  passwordDigest: string;
}

const APPLICATIONS_KEY = 'mediqueue_doctor_applications_v1';
const ADMINS_KEY = 'mediqueue_local_admins_v1';
const ADMIN_SESSION_KEY = 'mediqueue_local_admin_session_v1';

function readList<T>(key: string): T[] {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T[] : [];
  } catch {
    return [];
  }
}

export const getDoctorApplications = () => readList<DoctorApplication>(APPLICATIONS_KEY);

export function saveDoctorApplication(application: Omit<DoctorApplication, 'id' | 'status' | 'submittedAt'>) {
  const applications = getDoctorApplications();
  const existing = applications.find((item) => item.email.toLowerCase() === application.email.toLowerCase());
  if (existing?.status === 'PENDING') return { ok: false, message: 'Your application is already awaiting review.' };

  const next: DoctorApplication = {
    ...application,
    id: existing?.id ?? `application-${crypto.randomUUID()}`,
    status: 'PENDING',
    submittedAt: new Date().toISOString(),
  };
  localStorage.setItem(APPLICATIONS_KEY, JSON.stringify([next, ...applications.filter((item) => item.id !== next.id)]));
  return { ok: true, message: 'Your application has been sent to the admin for review.' };
}

export async function createDoctorApplication(application: Omit<DoctorApplication, 'id' | 'status' | 'submittedAt' | 'passwordDigest'>, password: string) {
  const passwordDigest = await digestPassword(password);
  return saveDoctorApplication({ ...application, passwordDigest });
}

export async function verifyDoctorPassword(application: DoctorApplication, password: string) {
  return application.passwordDigest === await digestPassword(password);
}

export function updateDoctorApplicationStatus(id: string, status: Exclude<ApplicationStatus, 'PENDING'>) {
  const applications = getDoctorApplications().map((item) => item.id === id
    ? { ...item, status, reviewedAt: new Date().toISOString() }
    : item);
  localStorage.setItem(APPLICATIONS_KEY, JSON.stringify(applications));
  return applications;
}

async function digestPassword(password: string) {
  const bytes = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createLocalAdmin(fullName: string, email: string, password: string, state: string, city: string) {
  const admins = readList<LocalAdminAccount>(ADMINS_KEY);
  if (admins.some((admin) => admin.email.toLowerCase() === email.toLowerCase())) {
    return { ok: false, message: 'An admin account already uses this email.' };
  }
  admins.push({ fullName, email, state, city, passwordDigest: await digestPassword(password) });
  localStorage.setItem(ADMINS_KEY, JSON.stringify(admins));
  localStorage.setItem(ADMIN_SESSION_KEY, email);
  return { ok: true, message: 'Admin account created.' };
}

export async function signInLocalAdmin(email: string, password: string, state: string, city: string) {
  const admins = readList<LocalAdminAccount>(ADMINS_KEY);
  const admin = admins.find((item) => item.email.toLowerCase() === email.toLowerCase());
  if (!admin || admin.passwordDigest !== await digestPassword(password)) {
    return { ok: false, message: 'Email or password is incorrect.' };
  }
  localStorage.setItem(ADMINS_KEY, JSON.stringify(admins.map((item) => item.email.toLowerCase() === email.toLowerCase() ? { ...item, state, city } : item)));
  localStorage.setItem(ADMIN_SESSION_KEY, admin.email);
  return { ok: true, message: 'Signed in.' };
}

export function getLocalAdminSession() {
  return localStorage.getItem(ADMIN_SESSION_KEY);
}

export function endLocalAdminSession() {
  localStorage.removeItem(ADMIN_SESSION_KEY);
}
