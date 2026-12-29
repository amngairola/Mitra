import { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";
import { AppError } from "./appError.js";

export interface VerifiedGoogleIdentity {
  googleId: string;
  email: string;
  name: string;
  emailVerified: boolean;
  avatarUrl?: string | null;
}

export function sanitizeGoogleAvatarUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith(".googleusercontent.com") && host !== "googleusercontent.com") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export type GoogleTokenVerifier = (idToken: string) => Promise<VerifiedGoogleIdentity>;

let cachedGoogleClientId = "";
let cachedGoogleClient: OAuth2Client | null = null;

function getSharedGoogleOAuthClient(clientId: string): OAuth2Client {
  if (!cachedGoogleClient || cachedGoogleClientId !== clientId) {
    cachedGoogleClientId = clientId;
    cachedGoogleClient = new OAuth2Client(clientId);
  }
  return cachedGoogleClient;
}

const GOOGLE_VERIFY_TIMEOUT_MS = 10_000;

/**
 * Verifies a Google Sign-In ID token server-side.
 * Reuses a singleton OAuth2Client so Google's JWKS certificates remain cached across logins.
 * Applies a bounded timeout so stalled JWKS fetches cannot hang authentication indefinitely.
 * Intentionally verifies identity only — does NOT request or grant Gmail scopes.
 */
export const defaultGoogleTokenVerifier: GoogleTokenVerifier = async (idToken: string) => {
  if (!env.GOOGLE_CLIENT_ID) {
    console.error("[auth.google] GOOGLE_CLIENT_ID is not configured");
    throw new AppError(
      503,
      "GOOGLE_AUTH_NOT_CONFIGURED",
      "Google Sign-In is currently unavailable. Please try again or continue as Guest.",
    );
  }

  const client = getSharedGoogleOAuthClient(env.GOOGLE_CLIENT_ID);

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ticket = await Promise.race([
      client.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new AppError(
              504,
              "GOOGLE_VERIFICATION_TIMEOUT",
              "Google identity verification timed out. Please try again.",
            ),
          );
        }, GOOGLE_VERIFY_TIMEOUT_MS);
      }),
    ]);
    const payload = ticket.getPayload();

    if (!payload || !payload.sub || !payload.email) {
      throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google identity payload is incomplete");
    }

    return {
      googleId: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name?.trim() || payload.email.split("@")[0] || "Mitraa User",
      emailVerified: Boolean(payload.email_verified),
      avatarUrl: sanitizeGoogleAvatarUrl(payload.picture),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  } finally {
    if (timer) clearTimeout(timer);
  }
};
