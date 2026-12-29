import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../.env") });

const isProd = process.env.NODE_ENV === "production";

const optionalBlankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  CORS_ORIGIN: isProd
    ? z.string().trim().min(1, "CORS_ORIGIN is required in production")
    : z.string().trim().min(1).default("http://localhost:3000"),
  DATABASE_URL: z.string().url().optional(),
  JWT_ACCESS_SECRET: isProd
    ? z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters in production")
    : z.string().min(16).default(crypto.randomBytes(32).toString("hex")),
  JWT_REFRESH_SECRET: isProd
    ? z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters in production")
    : z.string().min(16).default(crypto.randomBytes(32).toString("hex")),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhd]$/i, "JWT_ACCESS_EXPIRES_IN must match <number><s|m|h|d>")
    .default("15m"),
  JWT_REFRESH_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhd]$/i, "JWT_REFRESH_EXPIRES_IN must match <number><s|m|h|d>")
    .default("7d"),
  GUEST_SESSION_TTL: z.preprocess(
    optionalBlankToUndefined,
    z
      .string()
      .regex(/^\d+[smhd]$/i, "GUEST_SESSION_TTL must match <number><s|m|h|d>")
      .default("24h"),
  ),
  REFRESH_COOKIE_NAME: z.string().min(1).default("applyflow_refresh_token"),
  COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("lax"),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  GOOGLE_CLIENT_ID: z.string().trim().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().trim().optional().default(""),
  GMAIL_OAUTH_REDIRECT_URI: z.string().trim().optional().default(""),
  GMAIL_TOKEN_ENCRYPTION_KEY: z.string().trim().optional().default(""),
  GEMINI_API_KEY: z.string().trim().optional().default(""),
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-2.5-flash"),
  HF_TOKEN: z.string().trim().optional().default(""),
  HF_BASE_URL: z.preprocess(
    optionalBlankToUndefined,
    z
      .string()
      .trim()
      .url("HF_BASE_URL must be a valid URL")
      .refine((u) => /^https?:\/\//i.test(u), "HF_BASE_URL must use http:// or https://")
      .default("https://router.huggingface.co/v1"),
  ),
  HF_MODEL: z.preprocess(
    optionalBlankToUndefined,
    z.string().trim().min(1).default("Qwen/Qwen3-14B"),
  ),
  HF_EMAIL_TEMPERATURE: z.preprocess(
    optionalBlankToUndefined,
    z.coerce.number().min(0).max(2).default(0.7),
  ),
  HF_EMAIL_MAX_TOKENS: z.preprocess(
    optionalBlankToUndefined,
    z.coerce.number().int().min(128).max(4096).default(900),
  ),
  HF_TIMEOUT_MS: z.preprocess(
    optionalBlankToUndefined,
    z.coerce.number().int().min(2000).max(120000).default(25000),
  ),
  COMPOSIO_API_KEY: z.string().trim().optional().default(""),
  COMPOSIO_GMAIL_AUTH_CONFIG_ID: z.string().trim().optional().default(""),
  FRONTEND_URL: z.string().trim().url().optional(),
  UPLOAD_DIR: z.string().trim().min(1).default("./uploads/resumes"),
  MAX_RESUME_SIZE_MB: z.coerce.number().positive().max(25).default(5),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("Invalid backend environment variables:", parsedEnv.error.flatten().fieldErrors);
  process.exit(1);
}

const cookieSecure = parsedEnv.data.COOKIE_SECURE ?? parsedEnv.data.NODE_ENV === "production";

if (parsedEnv.data.COOKIE_SAME_SITE === "none" && !cookieSecure) {
  console.error(
    "Invalid backend environment variables: COOKIE_SAME_SITE='none' requires COOKIE_SECURE=true (HTTPS).",
  );
  process.exit(1);
}

if (
  parsedEnv.data.NODE_ENV === "production" &&
  parsedEnv.data.JWT_ACCESS_SECRET === parsedEnv.data.JWT_REFRESH_SECRET
) {
  console.error(
    "Invalid backend environment variables: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production.",
  );
  process.exit(1);
}

const corsOrigins = parsedEnv.data.CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const frontendUrl = (parsedEnv.data.FRONTEND_URL || corsOrigins[0] || "").replace(/\/+$/, "");

if (parsedEnv.data.NODE_ENV === "production" && !frontendUrl) {
  console.error(
    "Invalid backend environment variables: FRONTEND_URL or CORS_ORIGIN must be set in production.",
  );
  process.exit(1);
}

export interface OAuthStartupValidation {
  valid: boolean;
  warnings: string[];
  errors: string[];
}

export function validateOAuthEnv(input: {
  nodeEnv: string;
  googleClientId: string;
  googleClientSecret: string;
  gmailRedirectUri: string;
  gmailEncryptionKey: string;
  frontendUrl: string;
}): OAuthStartupValidation {
  const warnings: string[] = [];
  const errors: string[] = [];
  const isProduction = input.nodeEnv === "production";

  const hasAnyGmailConfig = Boolean(
    input.googleClientSecret || input.gmailRedirectUri || input.gmailEncryptionKey,
  );

  if (hasAnyGmailConfig) {
    if (!input.googleClientId) {
      warnings.push("GOOGLE_CLIENT_ID is missing for Gmail OAuth.");
    }
    if (!input.googleClientSecret) {
      warnings.push("GOOGLE_CLIENT_SECRET is missing for Gmail OAuth.");
    }
    if (!input.gmailEncryptionKey) {
      warnings.push("GMAIL_TOKEN_ENCRYPTION_KEY is missing for Gmail OAuth.");
    }
    if (!input.gmailRedirectUri) {
      const msg = "GMAIL_OAUTH_REDIRECT_URI is missing (expected .../api/gmail/callback).";
      if (isProduction) errors.push(msg);
      else warnings.push(msg);
    }
  }

  if (input.gmailRedirectUri) {
    try {
      const parsed = new URL(input.gmailRedirectUri);
      if (parsed.pathname.includes("/api/auth/callback/google")) {
        errors.push(
          "GMAIL_OAUTH_REDIRECT_URI must point to the Express Gmail callback (/api/gmail/callback), not NextAuth's /api/auth/callback/google.",
        );
      } else if (parsed.pathname !== "/api/gmail/callback") {
        errors.push(
          `GMAIL_OAUTH_REDIRECT_URI path must be /api/gmail/callback (received ${parsed.pathname}).`,
        );
      }
      if (isProduction) {
        if (parsed.protocol !== "https:") {
          errors.push("GMAIL_OAUTH_REDIRECT_URI must use https:// in production.");
        }
        if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
          errors.push("GMAIL_OAUTH_REDIRECT_URI cannot use localhost in production.");
        }
      }
    } catch {
      errors.push("GMAIL_OAUTH_REDIRECT_URI is not a valid URL.");
    }
  }

  if (isProduction && input.frontendUrl) {
    try {
      const parsedFront = new URL(input.frontendUrl);
      if (parsedFront.hostname === "localhost" || parsedFront.hostname === "127.0.0.1") {
        errors.push("FRONTEND_URL cannot use localhost in production.");
      }
    } catch {
      errors.push("FRONTEND_URL is not a valid URL.");
    }
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
  };
}

export const env = {
  ...parsedEnv.data,
  cookieSecure,
  maxResumeSizeBytes: Math.round(parsedEnv.data.MAX_RESUME_SIZE_MB * 1024 * 1024),
  corsOrigins,
  frontendUrl,
};
