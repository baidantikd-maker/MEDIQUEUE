const configuredApiBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const isLocalApiUrl = configuredApiBase
  ? /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(configuredApiBase)
  : false;
const API_BASE = configuredApiBase && !(import.meta.env.PROD && isLocalApiUrl)
  ? configuredApiBase.replace(/\/$/, '')
  : import.meta.env.DEV
    ? 'http://localhost:5000'
    : 'https://mediqueue-ia6b.onrender.com';

const TOKEN_KEY = 'mediqueue_jwt_token_v1';
const USER_KEY = 'mediqueue_auth_user_v1';

export interface StoredAuthUser {
  id: string;
  fullName?: string;
  name?: string;
  email: string;
  phone?: string;
  state?: string;
  city?: string;
  role: 'PATIENT' | 'DOCTOR' | 'ADMIN';
  doctorId?: string;
}

export function getApiBase(): string {
  return API_BASE;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getStoredAuthUser(): StoredAuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as StoredAuthUser) : null;
  } catch {
    return null;
  }
}

export function setStoredAuthUser(user: StoredAuthUser | null) {
  try {
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAuthSession() {
  setAuthToken(null);
  setStoredAuthUser(null);
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error || data?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}
