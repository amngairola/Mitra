"use client";

import type { AuthResponse, PublicUser } from "@applyflow/shared";
import { useQueryClient } from "@tanstack/react-query";
import { signOut as nextAuthSignOut } from "next-auth/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { bindAuthTokenHandlers } from "@/lib/api-client";
import { runSingleFlightRefresh } from "@/lib/single-flight-refresh";
import { authService } from "@/services/auth.service";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  user: PublicUser | null;
  accessToken: string | null;
  status: AuthStatus;
  explicitLogout: boolean;
  setSession: (auth: AuthResponse) => void;
  refreshSession: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [explicitLogout, setExplicitLogout] = useState(false);
  const accessTokenRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setSession = useCallback((auth: AuthResponse) => {
    sessionEpochRef.current += 1;
    accessTokenRef.current = auth.accessToken;
    setExplicitLogout(false);
    setUser(auth.user);
    setAccessToken(auth.accessToken);
    setStatus("authenticated");
  }, []);

  const clearLocalSession = useCallback(
    (isExplicitLogout = false) => {
      sessionEpochRef.current += 1;
      accessTokenRef.current = null;
      setExplicitLogout(isExplicitLogout);
      setUser(null);
      setAccessToken(null);
      setStatus("unauthenticated");
      queryClient.clear();
    },
    [queryClient],
  );

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const startEpoch = sessionEpochRef.current;
    try {
      const refreshed = await runSingleFlightRefresh(() => authService.refresh());
      if (sessionEpochRef.current !== startEpoch) {
        return accessTokenRef.current;
      }
      if (mountedRef.current) {
        setSession(refreshed);
      } else {
        accessTokenRef.current = refreshed.accessToken;
      }
      return refreshed.accessToken;
    } catch {
      if (sessionEpochRef.current === startEpoch && mountedRef.current) {
        clearLocalSession(false);
      }
      return null;
    }
  }, [setSession, clearLocalSession]);

  const refreshSession = useCallback(async () => {
    return Boolean(await refreshAccessToken());
  }, [refreshAccessToken]);

  useEffect(() => {
    bindAuthTokenHandlers({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken,
    });
  }, [refreshAccessToken]);

  const logout = useCallback(async () => {
    sessionEpochRef.current += 1;
    try {
      await authService.logout();
    } catch {
      // Continue clearing local/NextAuth state even if backend is temporarily unreachable.
    }

    try {
      await nextAuthSignOut({ redirect: false });
    } catch {
      // Ignore if no NextAuth session cookie is present.
    }

    clearLocalSession(true);
  }, [clearLocalSession]);

  useEffect(() => {
    // Skip automatic refresh when completing Google OAuth so it cannot race with
    // POST /api/auth/backend-google or overwrite the newly created session.
    if (
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/auth/google/complete")
    ) {
      return;
    }

    let active = true;
    const startEpoch = sessionEpochRef.current;

    (async () => {
      try {
        const refreshed = await runSingleFlightRefresh(() => authService.refresh());
        if (active && sessionEpochRef.current === startEpoch) {
          setSession(refreshed);
        }
      } catch {
        if (active && sessionEpochRef.current === startEpoch) {
          clearLocalSession(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [setSession, clearLocalSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      status,
      explicitLogout,
      setSession,
      refreshSession,
      logout,
    }),
    [user, accessToken, status, explicitLogout, setSession, refreshSession, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
