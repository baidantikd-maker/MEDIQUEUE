import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest, AUTH_TOKEN_KEY, setUnauthorizedHandler } from '../lib/api';
import type { Role } from '../types/queue';

export type AuthRole = Role;
export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface AuthUser {
  id: string;
  name: string;
  role: AuthRole;
  email?: string | null;
  phone?: string | null;
  queueId?: string;
  verificationStatus: VerificationStatus;
}

type LoginCredentials =
  | { role: 'PATIENT'; phone: string; password: string }
  | { role: 'STAFF'; email: string; password: string }
  | { role: 'ADMIN'; email: string; password: string };

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  sessionError: string | null;
  login: (credentials: LoginCredentials) => Promise<void>;
  registerPatient: (input: { name: string; phone: string; password: string }) => Promise<void>;
  logout: () => void;
}

interface AuthResponse {
  token: string;
  user: Omit<AuthUser, 'verificationStatus'> & { verificationStatus?: VerificationStatus };
  verificationStatus?: VerificationStatus;
}

interface SessionResponse {
  user: AuthUser;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const logout = useCallback(() => {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    setToken(null);
    setUser(null);
    setSessionError(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    const storedToken = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!storedToken) {
      setIsLoading(false);
      return () => setUnauthorizedHandler(null);
    }

    setToken(storedToken);
    apiRequest<SessionResponse>('/api/v1/auth/me')
      .then((session) => setUser(session.user))
      .catch((error: unknown) => {
        if (!(error instanceof ApiError && error.status === 401)) {
          setSessionError('Unable to verify your saved session. Check your connection and retry.');
        }
      })
      .finally(() => setIsLoading(false));

    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const login = useCallback(async (credentials: LoginCredentials): Promise<void> => {
    setSessionError(null);
    if (credentials.role === 'PATIENT') {
      const response = await apiRequest<AuthResponse>('/api/v1/auth/patient/login', {
        method: 'POST',
        body: JSON.stringify({ phone: credentials.phone, password: credentials.password })
      });
      const authenticatedUser: AuthUser = {
        ...response.user,
        verificationStatus: 'VERIFIED'
      };
      localStorage.setItem(AUTH_TOKEN_KEY, response.token);
      setToken(response.token);
      setUser(authenticatedUser);
      return;
    }

    const path = credentials.role === 'ADMIN'
      ? '/api/v1/auth/admin/login'
      : '/api/v1/auth/staff/login';
    const response = await apiRequest<AuthResponse>(path, {
      method: 'POST',
      body: JSON.stringify({ email: credentials.email, password: credentials.password })
    });
    const authenticatedUser: AuthUser = {
      ...response.user,
      verificationStatus: response.verificationStatus ?? 'PENDING'
    };
    localStorage.setItem(AUTH_TOKEN_KEY, response.token);
    setToken(response.token);
    setUser(authenticatedUser);
  }, []);

  const registerPatient = useCallback(async (input: { name: string; phone: string; password: string }) => {
    setSessionError(null);
    const response = await apiRequest<AuthResponse>('/api/v1/auth/patient/register', {
      method: 'POST',
      body: JSON.stringify(input)
    });
    const authenticatedUser: AuthUser = { ...response.user, verificationStatus: 'VERIFIED' };
    localStorage.setItem(AUTH_TOKEN_KEY, response.token);
    setToken(response.token);
    setUser(authenticatedUser);
  }, []);

  const value = useMemo(() => ({ user, token, isLoading, sessionError, login, registerPatient, logout }), [user, token, isLoading, sessionError, login, registerPatient, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
