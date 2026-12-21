"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, clearStoredToken, getStoredToken, setStoredToken } from "@/lib/api";
import type { ZoonieUser } from "@/lib/types";

interface AuthContextValue {
  user: ZoonieUser | null;
  loading: boolean;
  pendingRecoveryKey: string | null;
  clearPendingRecoveryKey: () => void;
  refreshUser: () => Promise<ZoonieUser | null>;
  login: (identifier: string, password: string, remember: boolean) => Promise<ZoonieUser>;
  signup: (payload: {
    full_name: string;
    username: string;
    email?: string;
    password: string;
    confirm_password: string;
    remember_device: boolean;
  }) => Promise<{ user: ZoonieUser; recovery_key: string; recovery_warning: string }>;
  continueAsGuest: () => Promise<ZoonieUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ZoonieUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);

  const refreshUser = useCallback(async (): Promise<ZoonieUser | null> => {
    try {
      const data = await apiFetch<{ user: ZoonieUser }>("/api/auth/me");
      setUser(data.user);
      return data.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Skip local 127.0.0.1 session probe on public hosted HTTPS sites (like Vercel) so there are zero mixed-content console errors
    const isLocalHost =
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
    if (!isLocalHost && !process.env.NEXT_PUBLIC_API_BASE) {
      setLoading(false);
      return;
    }
    if (getStoredToken()) {
      void refreshUser();
    } else {
      void refreshUser();
    }
  }, [refreshUser]);

  const login = async (identifier: string, password: string, remember: boolean) => {
    const data = await apiFetch<{ user: ZoonieUser; token: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        identifier,
        password,
        remember_device: remember,
        device_label: typeof navigator !== "undefined" ? navigator.platform || "Local Device" : "Local Device",
      }),
    });
    setStoredToken(data.token, remember);
    setUser(data.user);
    return data.user;
  };

  const signup = async (payload: {
    full_name: string;
    username: string;
    email?: string;
    password: string;
    confirm_password: string;
    remember_device: boolean;
  }) => {
    const data = await apiFetch<{
      user: ZoonieUser;
      token: string;
      recovery_key: string;
      recovery_warning: string;
    }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        device_label: typeof navigator !== "undefined" ? navigator.platform || "Local Device" : "Local Device",
      }),
    });
    setStoredToken(data.token, payload.remember_device);
    setUser(data.user);
    setPendingRecoveryKey(data.recovery_key);
    return {
      user: data.user,
      recovery_key: data.recovery_key,
      recovery_warning: data.recovery_warning,
    };
  };

  const continueAsGuest = async () => {
    const data = await apiFetch<{ user: ZoonieUser; token: string }>("/api/auth/guest", {
      method: "POST",
    });
    setStoredToken(data.token, false);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore if already expired
    }
    clearStoredToken();
    setUser(null);
    setPendingRecoveryKey(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        pendingRecoveryKey,
        clearPendingRecoveryKey: () => setPendingRecoveryKey(null),
        refreshUser,
        login,
        signup,
        continueAsGuest,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
