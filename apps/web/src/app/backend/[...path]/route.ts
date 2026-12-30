import { NextResponse, type NextRequest } from "next/server";
import { getBackendBaseUrl, rewriteBackendSetCookie } from "@/lib/cookie-proxy";

const FORWARDED_REQUEST_HEADERS = ["authorization", "cookie", "content-type", "accept"];

function safeErrorResponse(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * Same-origin Backend-for-Frontend (BFF) proxy.
 *
 * All browser API requests go to /backend/* on the frontend origin (e.g.
 * https://app.vercel.app/backend/* or http://localhost:3000/backend/*), which
 * forwards them server-side to BACKEND_API_URL/api/*.
 *
 * Guarantees:
 * - Forwards exact backend 2xx/4xx/5xx JSON responses without converting auth errors into 500s.
 * - Rewrites HttpOnly refresh cookie Path from /api/auth to /backend/auth.
 * - Never exposes raw HTML error pages, stack traces, or Next.js import traces.
 */
async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  try {
    const { path: segments } = await context.params;
    if (!segments || segments.length === 0) {
      return safeErrorResponse(400, "BAD_REQUEST", "API path is required");
    }

    if (segments.some((seg) => seg === ".." || seg === ".")) {
      return safeErrorResponse(400, "BAD_REQUEST", "Invalid API path");
    }

    let backendBaseUrl: string;
    try {
      backendBaseUrl = getBackendBaseUrl();
    } catch (error) {
      console.error(
        "[bff.proxy] Backend URL configuration error:",
        error instanceof Error ? error.message : "Invalid configuration",
      );
      return safeErrorResponse(
        503,
        "BACKEND_NOT_CONFIGURED",
        "Authentication service is temporarily unavailable.",
      );
    }

    const targetUrl = `${backendBaseUrl}/api/${segments.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = req.headers.get(name);
      if (value) headers.set(name, value);
    }

    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const body = hasBody ? await req.arrayBuffer() : undefined;

    let backendResponse: Response;
    try {
      backendResponse = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: hasBody && body && body.byteLength > 0 ? body : undefined,
        redirect: "manual",
        cache: "no-store",
      });
    } catch {
      return safeErrorResponse(
        503,
        "BACKEND_UNREACHABLE",
        "Service is temporarily unavailable. Please try again shortly.",
      );
    }

    const responseHeaders = new Headers();
    const contentType = backendResponse.headers.get("content-type");
    if (contentType) responseHeaders.set("content-type", contentType);
    const location = backendResponse.headers.get("location");
    if (location) responseHeaders.set("location", location);
    responseHeaders.set(
      "cache-control",
      backendResponse.headers.get("cache-control") ?? "no-store",
    );

    const setCookies =
      typeof backendResponse.headers.getSetCookie === "function"
        ? backendResponse.headers.getSetCookie()
        : [];
    let cookiePathRewritten = false;
    let refreshSetCookieForwarded = false;
    for (const cookieHeader of setCookies) {
      const rewritten = rewriteBackendSetCookie(cookieHeader);
      if (rewritten !== cookieHeader) cookiePathRewritten = true;
      if (/^applyflow_refresh_token=/i.test(rewritten)) refreshSetCookieForwarded = true;
      responseHeaders.append("Set-Cookie", rewritten);
    }

    if (segments[0] === "auth" && segments[1] === "refresh") {
      const incomingCookieHeader = req.headers.get("cookie") ?? "";
      const hasRefreshCookie = /(?:^|;\s*)applyflow_refresh_token=/i.test(incomingCookieHeader);
      console.info(
        `[auth.restore.bff] refresh_cookie_present=${hasRefreshCookie} status=${backendResponse.status} set_cookie_forwarded=${refreshSetCookieForwarded} cookie_path_rewritten=${cookiePathRewritten}`,
      );
    }

    if (backendResponse.status === 204 || backendResponse.status === 304) {
      return new NextResponse(null, { status: backendResponse.status, headers: responseHeaders });
    }

    // Stream SSE responses directly without buffering so agent progress reaches the browser in real time.
    if (contentType && contentType.toLowerCase().includes("text/event-stream") && backendResponse.body) {
      responseHeaders.set("cache-control", "no-cache, no-transform");
      responseHeaders.set("x-accel-buffering", "no");
      responseHeaders.set("connection", "keep-alive");
      return new NextResponse(backendResponse.body, {
        status: backendResponse.status,
        headers: responseHeaders,
      });
    }

    const responseBody = await backendResponse.arrayBuffer();

    // Never forward raw upstream HTML/text 5xx error pages (e.g., proxy cold-start pages) to browser JS.
    if (
      backendResponse.status >= 500 &&
      (!contentType || !contentType.toLowerCase().includes("application/json"))
    ) {
      console.error(
        `[bff.proxy] Upstream returned non-JSON ${backendResponse.status} for /api/${segments.join("/")}`,
      );
      return safeErrorResponse(
        backendResponse.status === 503 ? 503 : 502,
        "BACKEND_ERROR",
        "Service is temporarily unavailable. Please try again shortly.",
      );
    }

    return new NextResponse(responseBody, {
      status: backendResponse.status,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error(
      "[bff.proxy] Unexpected proxy failure:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return safeErrorResponse(
      502,
      "PROXY_ERROR",
      "Service is temporarily unavailable. Please try again shortly.",
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
export const dynamic = "force-dynamic";
