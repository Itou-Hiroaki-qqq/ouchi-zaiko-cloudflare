"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";

export interface AuthUser {
  uid: string;
  name: string;
  email: string;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  homeId: string | null;
  logout: () => Promise<void>;
  refreshHomeId: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  homeId: null,
  logout: async () => {},
  refreshHomeId: async () => {},
  refreshUser: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [homeId, setHomeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // /api/auth/me を叩いてログイン状態を確認・更新する
  const fetchMe = async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        setUser(null);
        setHomeId(null);
        return;
      }
      const data = await res.json() as { uid: string; name: string; email: string; homeId: string | null };
      setUser({ uid: data.uid, name: data.name, email: data.email });
      setHomeId(data.homeId ?? null);
    } catch {
      setUser(null);
      setHomeId(null);
    }
  };

  useEffect(() => {
    fetchMe().finally(() => setLoading(false));
  }, []);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setHomeId(null);
  };

  const refreshHomeId = async () => {
    await fetchMe();
  };

  return (
    <AuthContext.Provider value={{ user, loading, homeId, logout, refreshHomeId, refreshUser: fetchMe }}>
      {children}
    </AuthContext.Provider>
  );
}
