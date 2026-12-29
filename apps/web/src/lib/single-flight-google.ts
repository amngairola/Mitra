import type { AuthResponse } from "@applyflow/shared";

let inFlightGoogleExchange: Promise<AuthResponse> | null = null;
let lastResolvedGoogleAuth: { auth: AuthResponse; resolvedAt: number } | null = null;

/**
 * Ensures React Strict Mode remounts or duplicate renders share one single-flight
 * POST /api/auth/backend-google request and never discard the resolved AuthResponse.
 */
export function runSingleFlightGoogleExchange(
  exchangeFn: () => Promise<AuthResponse>,
): Promise<AuthResponse> {
  if (lastResolvedGoogleAuth && Date.now() - lastResolvedGoogleAuth.resolvedAt < 10_000) {
    return Promise.resolve(lastResolvedGoogleAuth.auth);
  }
  if (!inFlightGoogleExchange) {
    inFlightGoogleExchange = exchangeFn()
      .then((auth) => {
        lastResolvedGoogleAuth = { auth, resolvedAt: Date.now() };
        return auth;
      })
      .finally(() => {
        inFlightGoogleExchange = null;
      });
  }
  return inFlightGoogleExchange;
}

export function clearSingleFlightGoogleExchange(): void {
  inFlightGoogleExchange = null;
  lastResolvedGoogleAuth = null;
}
