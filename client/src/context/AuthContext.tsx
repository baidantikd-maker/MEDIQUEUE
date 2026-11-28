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
  | { role: 'PATIENT'; phone: string; otp?: string }
  | { role: 'STAFF'; email: string; password: string }
  | { role: 'ADMIN'; email: string; password: string };

type LoginResult = { otpSent: true } | { otpSent: false };

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  sessionError: string | null;
  login: (credentials: LoginCredentials) => Promise<LoginResult>;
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

  const login = useCallback(async (credentials: LoginCredentials): Promise<LoginResult> => {
    setSessionError(null);
    if (credentials.role === 'PATIENT') {
      if (!credentials.otp) {
        await apiRequest<{ message: string }>('/api/v1/auth/patient/login', {
          method: 'POST',
          body: JSON.stringify({ phone: credentials.phone })
        });
        return { otpSent: true };
      }

      const response = await apiRequest<AuthResponse>('/api/v1/auth/patient/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: credentials.phone, otp: credentials.otp })
      });
      const authenticatedUser: AuthUser = {
        ...response.user,
        verificationStatus: 'VERIFIED'
      };
      localStorage.setItem(AUTH_TOKEN_KEY, response.token);
      setToken(response.token);
      setUser(authenticatedUser);
      return { otpSent: false };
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
    return { otpSent: false };
  }, []);

  const value = useMemo(() => ({ user, token, isLoading, sessionError, login, logout }), [user, token, isLoading, sessionError, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
