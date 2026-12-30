import type { ApiErrorResponse } from "@applyflow/shared";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  skipAuth?: boolean;
}

// Strictly in-memory token bridge populated by AuthProvider (never persisted to storage).
let getAccessTokenFn: () => string | null = () => null;
let refreshSessionFn: () => Promise<string | null> = async () => null;

export function bindAuthTokenHandlers(handlers: {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
}): void {
  getAccessTokenFn = handlers.getAccessToken;
  refreshSessionFn = handlers.refreshAccessToken;
}

/**
 * Centralized HTTP client for communicating with the ApplyFlow Express API.
 * Attaches the in-memory Bearer access token, sends HttpOnly refresh cookies via
 * credentials: "include", and transparently retries once if an access token expires.
 */
function resolveBffUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  // Route browser requests through the same-origin Next.js BFF proxy (/backend/*)
  // so HttpOnly refresh cookies remain first-party across separate Vercel/Render domains.
  const withoutApiPrefix = normalizedPath.startsWith("/api/")
    ? normalizedPath.slice("/api".length)
    : normalizedPath;
  return `/backend${withoutApiPrefix}`;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, credentials = "include", skipAuth = false, ...rest } = options;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = resolveBffUrl(normalizedPath);
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const performFetch = async (overrideToken?: string | null) => {
    const token = skipAuth ? null : (overrideToken ?? getAccessTokenFn());
    const mergedHeaders: Record<string, string> = {};
    if (typeof Headers !== "undefined" && headers instanceof Headers) {
      headers.forEach((value, key) => {
        mergedHeaders[key] = value;
      });
    } else if (Array.isArray(headers)) {
      for (const [key, value] of headers) {
        mergedHeaders[key] = value;
      }
    } else if (headers) {
      Object.assign(mergedHeaders, headers);
    }
    if (
      body !== undefined &&
      !isFormData &&
      !Object.keys(mergedHeaders).some((k) => k.toLowerCase() === "content-type")
    ) {
      mergedHeaders["Content-Type"] = "application/json";
    }
    if (token) {
      for (const key of Object.keys(mergedHeaders)) {
        if (key.toLowerCase() === "authorization") delete mergedHeaders[key];
      }
      mergedHeaders.Authorization = `Bearer ${token}`;
    }
    return fetch(url, {
      ...rest,
      credentials,
      headers: mergedHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
    });
  };

  let response = await performFetch();

  if (
    response.status === 401 &&
    !rest.signal?.aborted &&
    !skipAuth &&
    !normalizedPath.startsWith("/api/auth/")
  ) {
    const refreshedToken = await refreshSessionFn();
    if (refreshedToken && !rest.signal?.aborted) {
      response = await performFetch(refreshedToken);
    }
  }

  if (!response.ok) {
    let rawError: Record<string, unknown> | undefined;
    try {
      rawError = (await response.json()) as Record<string, unknown>;
    } catch {
      // Non-JSON error response; fall through to generic message.
    }

    const errorObj = (rawError as ApiErrorResponse | undefined)?.error;
    const fallbackMessage =
      response.status >= 500
        ? "Service is temporarily unavailable. Please try again shortly."
        : `Request failed with status ${response.status}`;

    throw new ApiClientError(
      response.status,
      errorObj?.code ?? (response.status >= 500 ? "SERVER_ERROR" : "HTTP_ERROR"),
      errorObj?.message ?? fallbackMessage,
      rawError,
      typeof errorObj?.requestId === "string" ? errorObj.requestId : undefined,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

/**
 * Fetch helper for streaming endpoints (e.g., SSE) that reuses the same-origin BFF URL mapping,
 * in-memory Bearer token attachment, and transparent 401 single-flight session refresh.
 */
export async function apiStreamFetch(
  path: string,
  options: Omit<RequestOptions, "body"> & { body?: unknown } = {},
): Promise<Response> {
  const { body, headers, credentials = "include", skipAuth = false, ...rest } = options;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = resolveBffUrl(normalizedPath);

  const performFetch = async (overrideToken?: string | null) => {
    const token = skipAuth ? null : (overrideToken ?? getAccessTokenFn());
    const mergedHeaders: Record<string, string> = {
      Accept: "text/event-stream",
    };
    if (headers && typeof headers === "object" && !Array.isArray(headers) && !(headers instanceof Headers)) {
      Object.assign(mergedHeaders, headers);
    }
    if (body !== undefined) {
      mergedHeaders["Content-Type"] = "application/json";
    }
    if (token) {
      mergedHeaders.Authorization = `Bearer ${token}`;
    }
    return fetch(url, {
      ...rest,
      credentials,
      headers: mergedHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  let response = await performFetch();
  if (
    response.status === 401 &&
    !rest.signal?.aborted &&
    !skipAuth &&
    !normalizedPath.startsWith("/api/auth/")
  ) {
    const refreshedToken = await refreshSessionFn();
    if (refreshedToken && !rest.signal?.aborted) {
      response = await performFetch(refreshedToken);
    }
  }

  if (!response.ok) {
    let rawError: Record<string, unknown> | undefined;
    try {
      rawError = (await response.json()) as Record<string, unknown>;
    } catch {
      // ignore non-JSON body
    }
    const errorObj = (rawError as ApiErrorResponse | undefined)?.error;
    throw new ApiClientError(
      response.status,
      errorObj?.code ?? (response.status >= 500 ? "SERVER_ERROR" : "HTTP_ERROR"),
      errorObj?.message ?? `Stream failed with status ${response.status}`,
      rawError,
      typeof errorObj?.requestId === "string" ? errorObj.requestId : undefined,
    );
  }

  return response;
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};
