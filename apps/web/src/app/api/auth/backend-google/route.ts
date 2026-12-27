import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { getBackendBaseUrl, rewriteBackendSetCookie } from "@/lib/cookie-proxy";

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
 * Server-side bridge connecting NextAuth.js v5 Google OAuth to the existing
 * ApplyFlow Express authentication endpoint (POST /api/auth/google).
 *
 * Security guarantees:
 * - Reads the Google ID token strictly from the encrypted server-side Auth.js JWT cookie.
 * - Never exposes the Google ID token, Google access token, or Client Secret to browser JS.
 * - Forwards Express's HttpOnly refresh cookie directly to the browser without reading/exposing it.
 * - Immediately clears Auth.js bridge cookies after single-use exchange.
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

  // Fallback only if neither cookie name hint matched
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
    const unavailable = NextResponse.json(
      {
        error: {
          code: "BACKEND_NOT_CONFIGURED",
          message: "Authentication service is temporarily unavailable.",
        },
      },
      { status: 503 },
    );
    clearAuthJsCookies(unavailable);
    return unavailable;
  }

  const backendStart = performance.now();
  let backendResponse: Response;
  try {
    backendResponse = await fetch(`${backendBaseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: googleIdToken }),
      cache: "no-store",
    });
  } catch {
    const badGateway = NextResponse.json(
      {
        error: {
          code: "BACKEND_UNREACHABLE",
          message: "Could not reach the ApplyFlow authentication server.",
        },
      },
      { status: 502 },
    );
    clearAuthJsCookies(badGateway);
    return badGateway;
  }
  const backendMs = Math.round(performance.now() - backendStart);

  let body: unknown;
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

  const response = NextResponse.json(body, { status: backendResponse.status });

  // CRITICAL: Clear temporary NextAuth bridge cookies FIRST.
  // NextResponse.cookies.set() rebuilds the Set-Cookie header map and silently
  // wipes any headers added earlier via response.headers.append("Set-Cookie", ...).
  clearAuthJsCookies(response);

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
