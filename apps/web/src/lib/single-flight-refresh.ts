import type { AuthResponse } from "@applyflow/shared";

let inFlightRefresh: Promise<AuthResponse> | null = null;

/**
 * Module-level single-flight guard prevents React Strict Mode double-mount and
 * simultaneous 401 retries from sending the same rotating refresh cookie twice.
 */
export function runSingleFlightRefresh(
  refreshFn: () => Promise<AuthResponse>,
): Promise<AuthResponse> {
  if (!inFlightRefresh) {
    inFlightRefresh = refreshFn().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

export function resetSingleFlightRefreshForTests(): void {
  inFlightRefresh = null;
}
