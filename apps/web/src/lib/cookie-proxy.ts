/**
 * Rewrites Express's refresh/avatar cookie Path from /api/auth to /backend/auth
 * when proxied through the Next.js same-origin BFF layer, keeping HttpOnly,
 * SameSite, Secure, Expires, and Max-Age attributes completely intact.
 */
export function rewriteBackendSetCookie(headerValue: string): string {
  return headerValue.replace(/;\s*Path=\/api\/auth(?:\/)?\b/gi, "; Path=/backend/auth");
}

export function getBackendBaseUrl(): string {
  const configured =
    process.env.BACKEND_API_URL?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim() || "";

  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("BACKEND_API_URL is not configured for production.");
    }
    return "http://localhost:4000";
  }

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error("BACKEND_API_URL must be a valid HTTP or HTTPS URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("BACKEND_API_URL must use http or https.");
  }

  return configured.replace(/\/+$/, "");
}
