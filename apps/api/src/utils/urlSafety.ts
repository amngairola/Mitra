import dns from "node:dns/promises";
import net from "node:net";
import { AppError } from "./appError.js";

const MAX_RESPONSE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB cap
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "ip6-localhost",
  "ip6-loopback",
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split("%")[0] ?? rawIp.toLowerCase();
  if (ip === "::" || ip === "::1") return true;
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // ULA fc00::/7
  if (ip.startsWith("64:ff9b:")) return true; // NAT64 well-known prefix 64:ff9b::/96
  if (ip.startsWith("100:")) return true; // Discard-Only 100::/64
  if (ip.startsWith("2001:db8:")) return true; // Documentation 2001:db8::/32
  if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
    return true; // Link-local fe80::/10
  }
  if (ip.startsWith("ff")) return true; // Multicast
  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice("::ffff:".length);
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped);
    }
    return true;
  }
  return false;
}

export function isBlockedIpAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({ address: entry.address }));
};

export async function assertSafePublicUrl(
  rawUrl: string,
  lookup: DnsLookupFn = defaultDnsLookup,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, "INVALID_URL", "Enter a valid http:// or https:// URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(400, "INVALID_URL_PROTOCOL", "Only http:// and https:// URLs are allowed");
  }

  if (parsed.username || parsed.password) {
    throw new AppError(400, "INVALID_URL", "URLs containing credentials are not allowed");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname) {
    throw new AppError(400, "INVALID_URL", "URL hostname is missing");
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localhost")
  ) {
    throw new AppError(
      400,
      "SSRF_BLOCKED",
      "Access to local or internal network addresses is not allowed",
    );
  }

  if (net.isIP(hostname)) {
    if (isBlockedIpAddress(hostname)) {
      throw new AppError(
        400,
        "SSRF_BLOCKED",
        "Access to private, loopback, or reserved IP addresses is not allowed",
      );
    }
    return parsed;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(hostname);
  } catch {
    throw new AppError(
      422,
      "URL_EXTRACTION_FAILED",
      "Could not resolve this website address. Please paste the job description manually.",
    );
  }

  if (addresses.length === 0) {
    throw new AppError(
      422,
      "URL_EXTRACTION_FAILED",
      "Could not resolve this website address. Please paste the job description manually.",
    );
  }

  for (const entry of addresses) {
    if (isBlockedIpAddress(entry.address)) {
      throw new AppError(
        400,
        "SSRF_BLOCKED",
        "This URL resolves to a private or internal network address and cannot be fetched",
      );
    }
  }

  return parsed;
}

export type PublicUrlFetcher = (rawUrl: string) => Promise<{ html: string; finalUrl: string }>;

/**
 * Fetches a publicly accessible HTML job posting with SSRF defenses,
 * redirect re-validation, strict timeouts, and a 1.5 MB response cap.
 * Never attempts to bypass authentication, CAPTCHAs, or anti-bot protections.
 */
export function createSafePublicUrlFetcher(
  lookup: DnsLookupFn = defaultDnsLookup,
  fetchImpl: typeof fetch = fetch,
): PublicUrlFetcher {
  return async (rawUrl: string) => {
    let currentUrl = await assertSafePublicUrl(rawUrl, lookup);

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      let response: Response;
      try {
        response = await fetchImpl(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": "ApplyFlowJobImporter/1.0 (+public-page-reader)",
            Accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8",
          },
        });
      } catch (error) {
        clearTimeout(timeout);
        const isAbort = error instanceof Error && error.name === "AbortError";
        throw new AppError(
          422,
          "URL_EXTRACTION_FAILED",
          isAbort
            ? "The job page took too long to respond. Please paste the job description manually."
            : "Could not fetch the job page. Please paste the job description manually.",
        );
      }

      try {
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel().catch(() => undefined);
          const location = response.headers.get("location");
          if (!location) {
            throw new AppError(
              422,
              "URL_EXTRACTION_FAILED",
              "Redirect location was missing. Please paste the job description manually.",
            );
          }
          if (redirectCount === MAX_REDIRECTS) {
            throw new AppError(
              422,
              "URL_EXTRACTION_FAILED",
              "Too many redirects when opening this job URL. Please paste the job description manually.",
            );
          }
          const nextUrl = new URL(location, currentUrl).toString();
          currentUrl = await assertSafePublicUrl(nextUrl, lookup);
          continue;
        }

        if (response.status === 401 || response.status === 403 || response.status === 429) {
          await response.body?.cancel().catch(() => undefined);
          throw new AppError(
            422,
            "URL_ACCESS_RESTRICTED",
            "This site requires login or restricts automated access. Please paste the job description instead.",
          );
        }

        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new AppError(
            422,
            "URL_EXTRACTION_FAILED",
            `The page returned HTTP ${response.status}. Please paste the job description instead.`,
          );
        }

        const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
        if (
          contentType &&
          !contentType.includes("text/html") &&
          !contentType.includes("application/xhtml+xml") &&
          !contentType.includes("text/plain")
        ) {
          await response.body?.cancel().catch(() => undefined);
          throw new AppError(
            422,
            "URL_UNSUPPORTED_CONTENT",
            "This URL does not point to a readable HTML job page. Please paste the job description instead.",
          );
        }

        const declaredLength = Number(response.headers.get("content-length") ?? "0");
        if (declaredLength > MAX_RESPONSE_BYTES) {
          await response.body?.cancel().catch(() => undefined);
          throw new AppError(
            422,
            "URL_RESPONSE_TOO_LARGE",
            "The page is too large to process safely. Please paste the job description instead.",
          );
        }

        const reader = response.body?.getReader();
        if (!reader) {
          const text = await response.text();
          if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
            throw new AppError(
              422,
              "URL_RESPONSE_TOO_LARGE",
              "The page is too large to process safely. Please paste the job description instead.",
            );
          }
          return { html: text, finalUrl: currentUrl.toString() };
        }

        const chunks: Uint8Array[] = [];
        let totalBytes = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            await reader.cancel().catch(() => undefined);
            throw new AppError(
              422,
              "URL_RESPONSE_TOO_LARGE",
              "The page is too large to process safely. Please paste the job description instead.",
            );
          }
          chunks.push(value);
        }

        const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
        return { html, finalUrl: currentUrl.toString() };
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new AppError(
      422,
      "URL_EXTRACTION_FAILED",
      "Could not extract content from this URL. Please paste the job description instead.",
    );
  };
}
