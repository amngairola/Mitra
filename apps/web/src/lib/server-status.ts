export type ServerWakeState = "idle" | "connecting" | "waking" | "ready" | "error";

export interface ServerStatusSnapshot {
  state: ServerWakeState;
  attempts: number;
  wasColdStart: boolean;
  lastError: string | null;
}

export interface ServerWakeOptions {
  healthUrl?: string;
  fetchImpl?: typeof fetch;
  requestTimeoutMs?: number;
  maxDurationMs?: number;
  backoffMs?: ReadonlyArray<number>;
  wakingThresholdMs?: number;
}

const DEFAULT_BACKOFF_MS = [2000, 4000, 8000, 12000] as const;

let currentSnapshot: ServerStatusSnapshot = {
  state: "idle",
  attempts: 0,
  wasColdStart: false,
  lastError: null,
};

let inFlightPromise: Promise<boolean> | null = null;
const listeners = new Set<(snap: ServerStatusSnapshot) => void>();

function emit(next: ServerStatusSnapshot) {
  currentSnapshot = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function getServerStatusSnapshot(): ServerStatusSnapshot {
  return currentSnapshot;
}

export function subscribeServerStatus(
  listener: (snap: ServerStatusSnapshot) => void,
): () => void {
  listeners.add(listener);
  listener(currentSnapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function resetServerStatusForTests(): void {
  inFlightPromise = null;
  currentSnapshot = {
    state: "idle",
    attempts: 0,
    wasColdStart: false,
    lastError: null,
  };
  listeners.clear();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Single-flight backend wake-up check designed for Render Free cold starts.
 * Deduplicates concurrent calls across components and stops retrying once ready.
 */
export function ensureBackendReady(options: ServerWakeOptions = {}): Promise<boolean> {
  if (currentSnapshot.state === "ready" && !options.fetchImpl) {
    return Promise.resolve(true);
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }

  const healthUrl = options.healthUrl ?? "/backend/health";
  const fetchImpl = options.fetchImpl ?? fetch;
  const requestTimeoutMs = options.requestTimeoutMs ?? 8_000;
  const maxDurationMs = options.maxDurationMs ?? 60_000;
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  const wakingThresholdMs = options.wakingThresholdMs ?? 2_000;
  const startedAt = Date.now();

  inFlightPromise = (async () => {
    emit({
      state: "connecting",
      attempts: 0,
      wasColdStart: false,
      lastError: null,
    });

    let attempt = 0;
    let wakingMarked = false;

    while (Date.now() - startedAt < maxDurationMs) {
      attempt += 1;
      const wakingTimer =
        !wakingMarked
          ? setTimeout(() => {
              if (currentSnapshot.state === "connecting") {
                wakingMarked = true;
                emit({
                  state: "waking",
                  attempts: attempt,
                  wasColdStart: true,
                  lastError: null,
                });
              }
            }, wakingThresholdMs)
          : null;

      try {
        const response = await fetchImpl(healthUrl, {
          method: "GET",
          cache: "no-store",
          signal:
            typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
              ? AbortSignal.timeout(requestTimeoutMs)
              : undefined,
        });

        if (wakingTimer) clearTimeout(wakingTimer);

        if (response.ok) {
          emit({
            state: "ready",
            attempts: attempt,
            wasColdStart: wakingMarked || attempt > 1,
            lastError: null,
          });
          return true;
        }
      } catch {
        if (wakingTimer) clearTimeout(wakingTimer);
        // Transient cold-start timeout or 502/503 — retry with backoff.
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed >= maxDurationMs) break;

      wakingMarked = true;
      emit({
        state: "waking",
        attempts: attempt,
        wasColdStart: true,
        lastError: null,
      });

      const waitMs = backoffMs[Math.min(attempt - 1, backoffMs.length - 1)] ?? 10_000;
      const remainingMs = maxDurationMs - (Date.now() - startedAt);
      if (remainingMs <= 0) break;
      await delay(Math.min(waitMs, remainingMs));
    }

    emit({
      state: "error",
      attempts: attempt,
      wasColdStart: true,
      lastError: "Unable to connect. Please try again.",
    });
    return false;
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

export function retryBackendWakeup(options: ServerWakeOptions = {}): Promise<boolean> {
  if (currentSnapshot.state === "error") {
    currentSnapshot = {
      ...currentSnapshot,
      state: "idle",
      lastError: null,
    };
  }
  return ensureBackendReady(options);
}
