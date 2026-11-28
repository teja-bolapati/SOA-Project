import React, { createContext, useCallback, useContext, useState } from 'react';
import { api, setApiAuthToken } from '../api/client';
import type { UserProfile, UserRole } from '../types';

export function roleHomeRoute(role?: UserRole | null): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'WAREHOUSE_MANAGER':
      return '/warehouse';
    case 'PHARMACIST':
      return '/pharmacist';
    case 'SUPPLIER':
      return '/supplier';
    case 'DELIVERY_PARTNER':
      return '/delivery';
    case 'CUSTOMER':
    default:
      return '/profile';
  }
}

export function roleLabel(role?: UserRole | null): string {
  switch (role) {
    case 'ADMIN':
      return 'Admin Console';
    case 'WAREHOUSE_MANAGER':
      return 'Warehouse Portal';
    case 'PHARMACIST':
      return 'Pharmacist Portal';
    case 'SUPPLIER':
      return 'Supplier Portal';
    case 'DELIVERY_PARTNER':
      return 'Delivery Portal';
    default:
      return 'My Profile';
  }
}

export type AuthModalTab = 'login' | 'register' | 'admin-setup';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isStaff: boolean;
  authModalOpen: boolean;
  authModalTab: AuthModalTab;
  pendingRedirect: string | null;
  openAuthModal: (tab?: AuthModalTab, redirectTo?: string | null) => void;
  closeAuthModal: () => void;
  setAuthModalTab: (tab: AuthModalTab) => void;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (name: string, email: string, password: string, phone: string) => Promise<UserProfile>;
  bootstrapAdmin: (name: string, email: string, password: string, passcode?: string) => Promise<UserProfile>;
  refreshProfile: () => Promise<void>;
  updateLocalUser: (next: UserProfile) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(true);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('login');
  const [pendingRedirect, setPendingRedirect] = useState<string | null>(null);

  const openAuthModal = useCallback((tab: AuthModalTab = 'login', redirectTo?: string | null) => {
    setAuthModalTab(tab);
    if (redirectTo !== undefined) {
      setPendingRedirect(redirectTo);
    }
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const applySession = useCallback((nextToken: string, nextUser: UserProfile) => {
    setApiAuthToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setAuthModalOpen(false);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post('/users/login', { email, password });
      applySession(res.data.token, res.data.user);
      return res.data.user as UserProfile;
    },
    [applySession]
  );

  const register = useCallback(
    async (name: string, email: string, password: string, phone: string) => {
      const res = await api.post('/users/register', { name, email, password, phone });
      applySession(res.data.token, res.data.user);
      return res.data.user as UserProfile;
    },
    [applySession]
  );

  const bootstrapAdmin = useCallback(
    async (name: string, email: string, password: string, passcode?: string) => {
      const res = await api.post('/users/bootstrap-admin', { name, email, password, passcode });
      applySession(res.data.token, res.data.user);
      return res.data.user as UserProfile;
    },
    [applySession]
  );

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    const res = await api.get('/users/profile');
    setUser(res.data);
  }, [token]);

  const updateLocalUser = useCallback((next: UserProfile) => {
    setUser(next);
  }, []);

  const logout = useCallback(() => {
    setApiAuthToken(null);
    setToken(null);
    setUser(null);
    setPendingRedirect(null);
    setAuthModalTab('login');
    setAuthModalOpen(true);
  }, []);

  const isStaff = Boolean(
    user && ['ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER'].includes(user.role)
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(user && token),
        isStaff,
        authModalOpen,
        authModalTab,
        pendingRedirect,
        openAuthModal,
        closeAuthModal,
        setAuthModalTab,
        login,
        register,
        bootstrapAdmin,
        refreshProfile,
        updateLocalUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
