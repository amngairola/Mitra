import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { getBackendBaseUrl, rewriteBackendSetCookie } from "@/lib/cookie-proxy";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

const BACKEND_EXCHANGE_TIMEOUT_MS = 25_000;

const AUTH_JS_COOKIES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "authjs.callback-url",
  "__Secure-authjs.callback-url",
  "authjs.csrf-token",
  "__Host-authjs.csrf-token",
];

function clearAuthJsCookies(response: NextResponse): void {
  const isSecure = process.env.NODE_ENV === "production";
  for (const name of AUTH_JS_COOKIES) {
    response.cookies.set(name, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-") || name.startsWith("__Host-") ? true : isSecure,
      path: "/",
      maxAge: 0,
    });
  }
}

/**
 * Server-side bridge connecting NextAuth.js v5 Google OAuth to the Express
 * authentication endpoint (POST /api/auth/google).
 *
 * Security & reliability guarantees:
 * - Reads the Google ID token strictly from the encrypted server-side Auth.js JWT cookie.
 * - Uses a bounded timeout so stalled cold-start/upstream calls never hang indefinitely.
 * - Preserves the temporary Auth.js cookie on transient 502/503/504 errors so immediate Retry works.
 * - Clears temporary Auth.js bridge cookies immediately upon completion or definitive auth error.
 */
export async function POST(req: NextRequest) {
  const totalStart = performance.now();
  const authSecret = process.env.AUTH_SECRET;
  if (!authSecret) {
    return NextResponse.json(
      {
        error: {
          code: "AUTH_NOT_CONFIGURED",
          message: "Server authentication secret (AUTH_SECRET) is not configured.",
        },
      },
      { status: 503 },
    );
  }

  const tokenStart = performance.now();
  const hasSecureCookie = req.cookies.has("__Secure-authjs.session-token");
  const hasStandardCookie = req.cookies.has("authjs.session-token");
  const preferredSecure = hasSecureCookie
    ? true
    : hasStandardCookie
      ? false
      : req.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production";

  let resolvedToken = await getToken({
    req,
    secret: authSecret,
    secureCookie: preferredSecure,
  });

  if (!resolvedToken && !hasSecureCookie && !hasStandardCookie) {
    resolvedToken = await getToken({
      req,
      secret: authSecret,
      secureCookie: !preferredSecure,
    });
  }
  const tokenReadMs = Math.round(performance.now() - tokenStart);

  const googleIdToken = resolvedToken?.googleIdToken;

  if (!googleIdToken || typeof googleIdToken !== "string") {
    const unauthorized = NextResponse.json(
      {
        error: {
          code: "MISSING_GOOGLE_ID_TOKEN",
          message: "No verified Google sign-in session found. Please try signing in again.",
        },
      },
      { status: 401 },
    );
    clearAuthJsCookies(unauthorized);
    return unauthorized;
  }

  let backendBaseUrl: string;
  try {
    backendBaseUrl = getBackendBaseUrl();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "BACKEND_NOT_CONFIGURED",
          message: "Authentication service is temporarily unavailable.",
        },
      },
      { status: 503 },
    );
  }

  const backendStart = performance.now();
  let backendResponse: Response;
  try {
    backendResponse = await fetch(`${backendBaseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: googleIdToken }),
      cache: "no-store",
      signal:
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(BACKEND_EXCHANGE_TIMEOUT_MS)
          : undefined,
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    // Preserve Auth.js cookie on transient timeout/network errors so immediate retry succeeds.
    return NextResponse.json(
      {
        error: {
          code: isTimeout ? "GATEWAY_TIMEOUT" : "BACKEND_UNREACHABLE",
          message: isTimeout
            ? "The authentication server took too long to respond. Please retry."
            : "Could not reach the Mitraa authentication server. Please retry.",
        },
      },
      { status: isTimeout ? 504 : 502 },
    );
  }
  const backendMs = Math.round(performance.now() - backendStart);

  const contentType = backendResponse.headers.get("content-type") ?? "";
  let body: unknown;
  if (contentType.toLowerCase().includes("application/json")) {
    try {
      body = await backendResponse.json();
    } catch {
      body = {
        error: {
          code: "INVALID_BACKEND_RESPONSE",
          message: "Received an invalid response from the authentication server.",
        },
      };
    }
  } else {
    body = {
      error: {
        code: "BACKEND_UNAVAILABLE",
        message: "The authentication server is temporarily unavailable. Please retry.",
      },
    };
  }

  const response = NextResponse.json(body, { status: backendResponse.status });

  // Clear temporary NextAuth bridge cookies ONLY on success or definitive 4xx auth error.
  // Keep them on transient 5xx so the user can retry immediately without repeating Google OAuth.
  if (backendResponse.ok || (backendResponse.status >= 400 && backendResponse.status < 500)) {
    clearAuthJsCookies(response);
  }

  let refreshCookieForwarded = false;
  if (backendResponse.ok) {
    const setCookies =
      typeof backendResponse.headers.getSetCookie === "function"
        ? backendResponse.headers.getSetCookie()
        : [];
    for (const cookieHeader of setCookies) {
      const rewritten = rewriteBackendSetCookie(cookieHeader);
      if (/^applyflow_refresh_token=/i.test(rewritten)) {
        refreshCookieForwarded = true;
      }
      response.headers.append("Set-Cookie", rewritten);
    }
  }

  const totalMs = Math.round(performance.now() - totalStart);
  console.info(
    `[auth.google.bridge] timing status=${backendResponse.status} refreshCookieForwarded=${refreshCookieForwarded} tokenReadMs=${tokenReadMs} backendMs=${backendMs} totalMs=${totalMs}`,
  );

  return response;
}
