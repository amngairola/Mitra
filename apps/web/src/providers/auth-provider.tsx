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
import { ApiClientError, bindAuthTokenHandlers } from "@/lib/api-client";
import { runSingleFlightRefresh } from "@/lib/single-flight-refresh";
import { authService } from "@/services/auth.service";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

interface AuthContextValue {
  user: PublicUser | null;
  accessToken: string | null;
  status: AuthStatus;
  authError: string | null;
  sessionExpiredCode: string | null;
  explicitLogout: boolean;
  setSession: (auth: AuthResponse) => void;
  clearSession: () => void;
  refreshSession: () => Promise<boolean>;
  retrySessionRestore: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isDefinitiveAuthFailure(error: unknown): boolean {
  return error instanceof ApiClientError && (error.status === 401 || error.status === 403);
}

function getSafeRestoreReason(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401 || error.status === 403) return error.code;
    if (error.status >= 500) return "backend_unavailable";
    return `http_${error.status}`;
  }
  return "network_error";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionExpiredCode, setSessionExpiredCode] = useState<string | null>(null);
  const [explicitLogout, setExplicitLogout] = useState(false);
  const accessTokenRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setSession = useCallback(
    (auth: AuthResponse) => {
      if (currentUserIdRef.current !== auth.user.id) {
        queryClient.clear();
      }
      currentUserIdRef.current = auth.user.id;
      sessionEpochRef.current += 1;
      accessTokenRef.current = auth.accessToken;
      setExplicitLogout(false);
      setAuthError(null);
      setSessionExpiredCode(null);
      setUser(auth.user);
      setAccessToken(auth.accessToken);
      setStatus("authenticated");
    },
    [queryClient],
  );

  const clearLocalSession = useCallback(
    (isExplicitLogout = false, expiredCode: string | null = null) => {
      currentUserIdRef.current = null;
      sessionEpochRef.current += 1;
      accessTokenRef.current = null;
      setExplicitLogout(isExplicitLogout);
      setAuthError(null);
      setSessionExpiredCode(expiredCode);
      setUser(null);
      setAccessToken(null);
      setStatus("unauthenticated");
      queryClient.clear();
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem("applyflow_composer_draft");
        } catch {
          // Ignore storage restrictions.
        }
      }
    },
    [queryClient],
  );

  const clearSession = useCallback(() => {
    clearLocalSession(false);
  }, [clearLocalSession]);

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
    } catch (error) {
      if (sessionEpochRef.current === startEpoch && mountedRef.current) {
        if (isDefinitiveAuthFailure(error)) {
          console.info(`[auth.restore] refresh_failed reason=${getSafeRestoreReason(error)}`);
          const code = error instanceof ApiClientError ? error.code : null;
          clearLocalSession(false, code === "GUEST_SESSION_EXPIRED" ? code : null);
        } else {
          // Do not destroy a potentially valid refresh session on temporary network/5xx failure.
          console.info(`[auth.restore] refresh_transient_failure reason=${getSafeRestoreReason(error)}`);
        }
      }
      return null;
    }
  }, [setSession, clearLocalSession]);

  const refreshSession = useCallback(async () => {
    return Boolean(await refreshAccessToken());
  }, [refreshAccessToken]);

  const restoreSession = useCallback(
    async (isActive: () => boolean = () => mountedRef.current) => {
      const startEpoch = sessionEpochRef.current;
      if (isActive()) {
        setStatus("loading");
        setAuthError(null);
      }
      console.info("[auth.restore] started");

      try {
        const refreshed = await runSingleFlightRefresh(() => authService.refresh());
        console.info(
          `[auth.restore] refresh_request_status=200 access_token_received=${Boolean(refreshed?.accessToken)} user_restored=${Boolean(refreshed?.user?.id)}`,
        );

        if (!isActive() || sessionEpochRef.current !== startEpoch) {
          return;
        }

        if (!refreshed?.accessToken || !refreshed?.user?.id) {
          console.info("[auth.restore] completed=error reason=invalid_backend_response");
          setStatus("error");
          setAuthError("Received an invalid session response. Please try again.");
          return;
        }

        setSession(refreshed);
        console.info("[auth.restore] completed=authenticated");
      } catch (error) {
        if (!isActive() || sessionEpochRef.current !== startEpoch) {
          return;
        }

        const reason = getSafeRestoreReason(error);
        const statusCode = error instanceof ApiClientError ? error.status : "network";
        console.info(`[auth.restore] refresh_request_status=${statusCode} reason=${reason}`);

        if (isDefinitiveAuthFailure(error)) {
          const code = error instanceof ApiClientError ? error.code : null;
          clearLocalSession(false, code === "GUEST_SESSION_EXPIRED" ? code : null);
          console.info(`[auth.restore] completed=unauthenticated reason=${reason}`);
        } else {
          // Keep status recoverable instead of logging out on temporary backend/network outages.
          setStatus("error");
          setAuthError("Unable to reach the server to restore your session. Please try again.");
          console.info(`[auth.restore] completed=error reason=${reason}`);
        }
      }
    },
    [setSession, clearLocalSession],
  );

  const retrySessionRestore = useCallback(async () => {
    await restoreSession(() => mountedRef.current);
  }, [restoreSession]);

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
    void restoreSession(() => active);

    return () => {
      active = false;
    };
  }, [restoreSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      status,
      authError,
      sessionExpiredCode,
      explicitLogout,
      setSession,
      clearSession,
      refreshSession,
      retrySessionRestore,
      logout,
    }),
    [
      user,
      accessToken,
      status,
      authError,
      sessionExpiredCode,
      explicitLogout,
      setSession,
      clearSession,
      refreshSession,
      retrySessionRestore,
      logout,
    ],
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
