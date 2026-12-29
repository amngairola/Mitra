import type { ApiErrorResponse, AuthResponse } from "@applyflow/shared";
import { ApiClientError, apiClient } from "@/lib/api-client";

const GOOGLE_EXCHANGE_CLIENT_TIMEOUT_MS = 30_000;

export const authService = {
  continueAsGuest(): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>("/api/auth/guest", undefined, { skipAuth: true });
  },

  refresh(): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>("/api/auth/refresh");
  },

  logout(): Promise<{ message: string }> {
    return apiClient.post<{ message: string }>("/api/auth/logout");
  },

  /**
   * Calls the Next.js server-side bridge that exchanges the server-held Google ID token
   * with Express POST /api/auth/google and forwards Express's HttpOnly Set-Cookie header.
   */
  async exchangeGoogleSession(): Promise<AuthResponse> {
    let response: Response;
    try {
      response = await fetch("/api/auth/backend-google", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        signal:
          typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(GOOGLE_EXCHANGE_CLIENT_TIMEOUT_MS)
            : undefined,
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ApiClientError(
        isTimeout ? 504 : 503,
        isTimeout ? "GOOGLE_EXCHANGE_TIMEOUT" : "BACKEND_UNREACHABLE",
        isTimeout
          ? "Sign-in took too long to complete. Please retry."
          : "Unable to reach the Mitraa authentication server. Please retry.",
      );
    }

    if (!response.ok) {
      let errorBody: ApiErrorResponse | undefined;
      try {
        errorBody = (await response.json()) as ApiErrorResponse;
      } catch {
        // Fall through to generic message.
      }
      throw new ApiClientError(
        response.status,
        errorBody?.error?.code ?? "GOOGLE_EXCHANGE_FAILED",
        errorBody?.error?.message ?? "Unable to complete Google Sign-In with the backend.",
      );
    }

    return (await response.json()) as AuthResponse;
  },
};
