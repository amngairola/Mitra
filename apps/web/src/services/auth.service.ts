import type {
  ApiErrorResponse,
  AuthResponse,
  LoginRequest,
  RegisterRequest,
} from "@applyflow/shared";
import { ApiClientError, apiClient } from "@/lib/api-client";

export const authService = {
  register(input: RegisterRequest): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>("/api/auth/register", input);
  },

  login(input: LoginRequest): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>("/api/auth/login", input);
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
    const response = await fetch("/api/auth/backend-google", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });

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
