import React, { createContext, useContext, useEffect, useState } from 'react';
import { AuthUser, PropertyItem } from '../types';
import { apiRequest, setStoredToken } from '../api/client';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  properties: PropertyItem[];
  selectedPropertyId: number | 'ALL';
  setSelectedPropertyId: (id: number | 'ALL') => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProperties: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [properties, setProperties] = useState<PropertyItem[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | 'ALL'>('ALL');

  const refreshProperties = async () => {
    try {
      const data = await apiRequest<{ properties: PropertyItem[] }>('/properties');
      setProperties(data.properties);
    } catch {
      setProperties([]);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const data = await apiRequest<{ user: AuthUser }>('/auth/me');
        setUser(data.user);
        if (data.user.role === 'CASHIER' && data.user.assignedPropertyId) {
          setSelectedPropertyId(data.user.assignedPropertyId);
        }
        await refreshProperties();
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = async (username: string, password: string) => {
    const data = await apiRequest<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(data.token);
    setUser(data.user);
    if (data.user.role === 'CASHIER' && data.user.assignedPropertyId) {
      setSelectedPropertyId(data.user.assignedPropertyId);
    } else {
      setSelectedPropertyId('ALL');
    }
    await refreshProperties();
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setProperties([]);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        properties,
        selectedPropertyId,
        setSelectedPropertyId,
        login,
        logout,
        refreshProperties,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
