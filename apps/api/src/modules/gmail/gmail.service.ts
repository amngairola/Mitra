import crypto from "node:crypto";
import type {
  CreateGmailDraftRequest,
  GmailConnectionStatusDTO,
  GmailDraftResponse,
  GmailMessageLogDTO,
  GmailSendResponse,
  SendGmailEmailRequest,
} from "@applyflow/shared";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { env, validateOAuthEnv } from "../../config/env.js";
import type {
  AuthRepository,
  GmailConnectionEntity,
  GmailRepository,
  JobsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { decryptSecret, encryptSecret } from "../../utils/tokenEncryption.js";

const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const GMAIL_SCOPES = ["openid", "email", GMAIL_COMPOSE_SCOPE, GMAIL_SEND_SCOPE];
const TOKEN_EXPIRY_BUFFER_MS = 60_000;

export interface GmailOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  encryptionKey: string;
  stateSecret: string;
  frontendUrl: string;
}

export interface ExchangedGmailTokens {
  gmailEmail: string;
  accessToken: string;
  refreshToken: string | null;
  scope: string;
  expiresAt: Date | null;
}

export interface RefreshedGmailTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

export interface GmailOAuthAdapter {
  buildAuthorizationUrl(state: string): string;
  exchangeCode(code: string): Promise<ExchangedGmailTokens>;
  refreshAccessToken(refreshToken: string): Promise<RefreshedGmailTokens>;
  createDraft(accessToken: string, rawMimeBase64Url: string): Promise<{ draftId: string }>;
  listRecentDrafts?(
    accessToken: string,
    maxResults?: number,
  ): Promise<Array<{ draftId: string; subject: string | null }>>;
  sendMessage(
    accessToken: string,
    rawMimeBase64Url: string,
  ): Promise<{ messageId: string; threadId: string | null }>;
  revokeToken(token: string): Promise<void>;
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function formatAddressList(raw: string | string[]): string {
  const list = Array.isArray(raw) ? raw : raw.split(",");
  return list
    .map((entry) => sanitizeHeader(entry))
    .filter(Boolean)
    .join(", ");
}

function wrapBase64Lines(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\r\n");
}

function normalizeCrlf(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, "\r\n");
}

function encodeSubjectHeader(subject: string): string {
  const clean = sanitizeHeader(subject);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;

  // Split by Unicode codepoint into <=45 UTF-8 byte segments so each RFC 2047 encoded-word stays <=75 chars.
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of clean) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (current && currentBytes + chBytes > 45) {
      chunks.push(`=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) {
    chunks.push(`=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`);
  }
  return chunks.join("\r\n ");
}

export function deriveGmailStateSecret(baseSecret: string): string {
  return crypto
    .createHmac("sha256", baseSecret)
    .update("applyflow:gmail_oauth_state:v1")
    .digest("hex");
}

function safeDecryptSecret(ciphertext: string, key: string, requestId?: string): string {
  try {
    return decryptSecret(ciphertext, key);
  } catch {
    throw new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization could not be verified. Please reconnect Gmail in Settings.",
      { requestId },
    );
  }
}

export function buildRawMimeMessage(input: {
  from: string;
  to: string | string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
}): string {
  const from = sanitizeHeader(input.from);
  const to = formatAddressList(input.to);
  const subjectClean = sanitizeHeader(input.subject);
  const normalizedText = normalizeCrlf(input.textBody);

  if (!from || !to || !subjectClean || !normalizedText.trim()) {
    throw new AppError(
      400,
      "GMAIL_BAD_REQUEST",
      "Email sender, recipient, subject, and body are required.",
    );
  }

  const ccFormatted = input.cc?.length ? formatAddressList(input.cc) : "";
  const bccFormatted = input.bcc?.length ? formatAddressList(input.bcc) : "";
  const ccHeader = ccFormatted ? `Cc: ${ccFormatted}` : null;
  const bccHeader = bccFormatted ? `Bcc: ${bccFormatted}` : null;
  const subject = encodeSubjectHeader(subjectClean);

  const encodedTextBody = wrapBase64Lines(Buffer.from(normalizedText, "utf8").toString("base64"));

  let mime: string;
  if (input.htmlBody && input.htmlBody.trim()) {
    const boundary = `mitraa_${crypto.randomBytes(12).toString("hex")}`;
    const normalizedHtml = normalizeCrlf(input.htmlBody);
    const encodedHtmlBody = wrapBase64Lines(Buffer.from(normalizedHtml, "utf8").toString("base64"));
    mime = [
      `From: ${from}`,
      `To: ${to}`,
      ...(ccHeader ? [ccHeader] : []),
      ...(bccHeader ? [bccHeader] : []),
      `Subject: ${subject}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      encodedTextBody,
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      encodedHtmlBody,
      "",
      `--${boundary}--`,
    ].join("\r\n");
  } else {
    mime = [
      `From: ${from}`,
      `To: ${to}`,
      ...(ccHeader ? [ccHeader] : []),
      ...(bccHeader ? [bccHeader] : []),
      `Subject: ${subject}`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      encodedTextBody,
    ].join("\r\n");
  }

  return Buffer.from(mime, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function getDefaultGmailOAuthConfig(): GmailOAuthConfig {
  return {
    clientId: env.GOOGLE_CLIENT_ID.trim(),
    clientSecret: env.GOOGLE_CLIENT_SECRET.trim(),
    redirectUri: env.GMAIL_OAUTH_REDIRECT_URI.trim(),
    encryptionKey: env.GMAIL_TOKEN_ENCRYPTION_KEY.trim(),
    stateSecret: env.JWT_ACCESS_SECRET,
    frontendUrl: env.frontendUrl,
  };
}

export function getMissingGmailEnvVars(config: GmailOAuthConfig): string[] {
  const missing: string[] = [];
  if (!config.clientId.trim()) missing.push("GOOGLE_CLIENT_ID");
  if (!config.clientSecret.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  if (!config.redirectUri.trim()) missing.push("GMAIL_OAUTH_REDIRECT_URI");
  if (!config.encryptionKey.trim()) missing.push("GMAIL_TOKEN_ENCRYPTION_KEY");
  return missing;
}

export function getGmailConfigValidationErrors(config: GmailOAuthConfig): string[] {
  if (!config.redirectUri.trim()) return [];
  return validateOAuthEnv({
    nodeEnv: env.NODE_ENV,
    googleClientId: config.clientId,
    googleClientSecret: config.clientSecret,
    gmailRedirectUri: config.redirectUri.trim(),
    gmailEncryptionKey: config.encryptionKey,
    frontendUrl: config.frontendUrl,
  }).errors;
}

function isTransientNetworkError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { name?: unknown; code?: unknown; message?: unknown; cause?: { code?: unknown } };
  if (record.name === "AbortError" || record.name === "TimeoutError") return true;
  const code = typeof record.code === "string" ? record.code : typeof record.cause?.code === "string" ? record.cause.code : "";
  if (/^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/i.test(code)) {
    return true;
  }
  const message = typeof record.message === "string" ? record.message : "";
  return /fetch failed|network|socket hang up|timed?\s*out|econnreset|etimedout/i.test(message);
}

/**
 * Classifies Google OAuth token refresh errors without marking temporary failures as revoked.
 * Exported for unit testing.
 */
export function classifyOAuthRefreshError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (isTransientNetworkError(error)) {
    return new AppError(
      503,
      "GMAIL_TEMPORARILY_UNAVAILABLE",
      "Unable to reach Gmail right now due to a temporary network error. Your connection is still active — please try again shortly.",
    );
  }

  const record = (typeof error === "object" && error !== null ? error : {}) as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
    response?: { status?: unknown; data?: { error?: unknown; error_description?: unknown } };
  };

  const status =
    typeof record.response?.status === "number"
      ? record.response.status
      : typeof record.status === "number"
        ? record.status
        : undefined;

  const oauthError =
    typeof record.response?.data?.error === "string"
      ? record.response.data.error.toLowerCase()
      : "";
  const oauthDesc =
    typeof record.response?.data?.error_description === "string"
      ? record.response.data.error_description
      : "";
  const message = typeof record.message === "string" ? record.message : "";
  const combined = `${oauthError} ${oauthDesc} ${message}`.toLowerCase();

  if (oauthError === "invalid_client" || oauthError === "unauthorized_client" || /\binvalid_client\b|\bunauthorized_client\b/.test(combined)) {
    console.error("[gmail.oauth] refresh_failed reason=invalid_client");
    return new AppError(
      502,
      "GMAIL_CLIENT_CONFIG_ERROR",
      "Gmail OAuth client configuration is invalid. Please verify server OAuth credentials.",
    );
  }

  if (oauthError === "insufficient_scope" || /\binsufficient_scope\b/.test(combined)) {
    return new AppError(
      403,
      "GMAIL_MISSING_SCOPE",
      "Your Gmail connection is missing the required permissions. Please reconnect Gmail in Settings.",
    );
  }

  if (
    oauthError === "invalid_grant" ||
    /\binvalid_grant\b|token has been expired or revoked|token revoked/i.test(combined)
  ) {
    return new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
    );
  }

  if (status === 429 || (typeof status === "number" && status >= 500)) {
    return new AppError(
      503,
      "GMAIL_TEMPORARILY_UNAVAILABLE",
      "Google authorization service is temporarily unavailable. Your connection is still active — please try again shortly.",
    );
  }

  if (status === 400 || status === 401) {
    return new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
    );
  }

  return new AppError(
    503,
    "GMAIL_TEMPORARILY_UNAVAILABLE",
    "Unable to refresh Gmail authorization right now. Please try again shortly.",
  );
}

interface ParsedGoogleApiErrorBody {
  googleStatus: string;
  reason: string;
  message: string;
}

function extractGoogleErrorMetadata(bodyText: string): ParsedGoogleApiErrorBody {
  if (!bodyText.trim()) {
    return { googleStatus: "", reason: "", message: "" };
  }
  try {
    const parsed = JSON.parse(bodyText) as {
      error?:
        | string
        | {
            status?: unknown;
            message?: unknown;
            errors?: Array<{ reason?: unknown; message?: unknown }>;
            details?: Array<{ reason?: unknown }>;
          };
      error_description?: unknown;
    };
    if (typeof parsed.error === "string") {
      return {
        googleStatus: parsed.error,
        reason: parsed.error,
        message: typeof parsed.error_description === "string" ? parsed.error_description : "",
      };
    }
    const errObj = parsed.error;
    if (!errObj) return { googleStatus: "", reason: "", message: "" };
    const reasonFromErrors =
      Array.isArray(errObj.errors) && typeof errObj.errors[0]?.reason === "string"
        ? errObj.errors[0].reason
        : "";
    const reasonFromDetails = Array.isArray(errObj.details)
      ? errObj.details.find((d) => typeof d?.reason === "string")?.reason ?? ""
      : "";
    return {
      googleStatus: typeof errObj.status === "string" ? errObj.status : "",
      reason: String(reasonFromDetails || reasonFromErrors || ""),
      message: typeof errObj.message === "string" ? errObj.message : "",
    };
  } catch {
    return { googleStatus: "", reason: "", message: bodyText.slice(0, 120) };
  }
}

export function parseGmailApiError(
  status: number,
  bodyText: string,
  options?: { operation?: string; requestId?: string },
): AppError {
  const meta = extractGoogleErrorMetadata(bodyText);
  const combined = `${meta.googleStatus} ${meta.reason} ${meta.message} ${bodyText}`.toLowerCase();
  const safeReason = (meta.reason || meta.googleStatus || "unknown").replace(/\s+/g, "_");
  const requestId = options?.requestId;

  console.error(
    `[gmail.api] requestId=${requestId ?? "none"} op=${options?.operation ?? "request"} httpStatus=${status} reason=${safeReason} googleStatus=${meta.googleStatus || "none"}`,
  );

  if (status === 401 || /\binvalid_grant\b|invalid credentials|unauthenticated/i.test(combined)) {
    return new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
      { requestId },
    );
  }

  if (
    status === 403 &&
    /insufficientpermissions|access_token_scope_insufficient|insufficient_scope|insufficient authentication scopes/i.test(
      combined,
    )
  ) {
    return new AppError(
      403,
      "GMAIL_MISSING_SCOPE",
      "Your Gmail connection does not have permission to compose or send emails. Please reconnect Gmail in Settings.",
      { requestId },
    );
  }

  if (
    status === 429 ||
    (status === 403 &&
      /ratelimitexceeded|userratelimitexceeded|dailylimitexceeded|quotaexceeded/i.test(combined))
  ) {
    return new AppError(
      429,
      "GMAIL_RATE_LIMITED",
      "Gmail rate limit or quota reached. Please wait a moment and try again.",
      { requestId },
    );
  }

  if (
    status === 403 &&
    /accessnotconfigured|service_disabled|gmail api has not been used/i.test(combined)
  ) {
    return new AppError(
      503,
      "GMAIL_API_DISABLED",
      "Gmail integration service is not enabled yet. Please try again later.",
      { requestId },
    );
  }

  if (status === 403) {
    return new AppError(
      403,
      "GMAIL_PERMISSION_DENIED",
      "Gmail denied permission for this request. Reconnecting your Gmail account or checking account access may help.",
      { requestId },
    );
  }

  if (status === 400) {
    if (/mail service not enabled|failedprecondition/i.test(combined)) {
      return new AppError(
        400,
        "GMAIL_ACCOUNT_UNSUPPORTED",
        "This Google account does not have an active Gmail inbox.",
        { requestId },
      );
    }
    if (/recipient|invalid to|invalid cc|invalid bcc|invalid header|address/i.test(combined)) {
      return new AppError(
        400,
        "GMAIL_INVALID_RECIPIENT",
        "Gmail rejected one or more recipient addresses. Check To, CC, and BCC and try again.",
        { requestId },
      );
    }
    return new AppError(
      400,
      "GMAIL_BAD_REQUEST",
      "Gmail could not process this email request. Check the recipient, subject, and message content.",
      { requestId },
    );
  }

  if (status >= 500) {
    return new AppError(
      status === 502 ? 502 : 503,
      "GMAIL_TEMPORARILY_UNAVAILABLE",
      "Gmail is temporarily unavailable right now. Your connection is still active — please retry in a moment.",
      { requestId },
    );
  }

  return new AppError(
    502,
    "GMAIL_API_ERROR",
    "Unable to complete the Gmail request right now. Please try again.",
    { requestId },
  );
}

export function getCanonicalGmailRedirectUri(config: GmailOAuthConfig): string {
  return config.redirectUri.trim();
}

export function createDefaultGmailOAuthAdapter(config: GmailOAuthConfig): GmailOAuthAdapter {
  const redirectUri = getCanonicalGmailRedirectUri(config);
  const createClient = () =>
    new OAuth2Client(config.clientId.trim(), config.clientSecret.trim(), redirectUri);

  return {
    buildAuthorizationUrl(state: string) {
      const client = createClient();
      const authorizationUrl = client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: false,
        redirect_uri: redirectUri,
        scope: GMAIL_SCOPES,
        state,
      });
      const sentRedirectUri = new URL(authorizationUrl).searchParams.get("redirect_uri") ?? "";
      console.info(
        `[gmail.oauth] authorize env=${env.NODE_ENV} configuredRedirectUri=${redirectUri || "(unset)"} sentRedirectUri=${sentRedirectUri || "(unset)"}`,
      );
      return authorizationUrl;
    },

    async exchangeCode(code: string): Promise<ExchangedGmailTokens> {
      const client = createClient();
      console.info(
        `[gmail.oauth] token_exchange env=${env.NODE_ENV} configuredRedirectUri=${redirectUri || "(unset)"} sentRedirectUri=${redirectUri || "(unset)"}`,
      );
      const { tokens } = await client.getToken({
        code,
        redirect_uri: redirectUri,
      });

      if (!tokens.access_token) {
        throw new AppError(502, "GMAIL_TOKEN_EXCHANGE_FAILED", "Google did not return an access token");
      }

      let gmailEmail = "";
      if (tokens.id_token) {
        const ticket = await client.verifyIdToken({
          idToken: tokens.id_token,
          audience: config.clientId,
        });
        const payload = ticket.getPayload();
        gmailEmail = payload?.email?.trim().toLowerCase() ?? "";
      }

      if (!gmailEmail) {
        client.setCredentials(tokens);
        const userinfo = await client.request<{ email?: string }>({
          url: "https://www.googleapis.com/oauth2/v3/userinfo",
        });
        gmailEmail = userinfo.data?.email?.trim().toLowerCase() ?? "";
      }

      if (!gmailEmail) {
        throw new AppError(
          502,
          "GMAIL_EMAIL_MISSING",
          "Could not verify the connected Gmail email address",
        );
      }

      return {
        gmailEmail,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
        scope: tokens.scope ?? GMAIL_SCOPES.join(" "),
        expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
      };
    },

    async refreshAccessToken(refreshToken: string): Promise<RefreshedGmailTokens> {
      const client = createClient();
      client.setCredentials({ refresh_token: refreshToken });
      try {
        const { credentials } = await client.refreshAccessToken();
        if (!credentials.access_token) {
          throw new Error("No access token returned");
        }
        return {
          accessToken: credentials.access_token,
          refreshToken: credentials.refresh_token?.trim() || null,
          expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
        };
      } catch (error) {
        throw classifyOAuthRefreshError(error);
      }
    },

    async createDraft(accessToken: string, rawMimeBase64Url: string): Promise<{ draftId: string }> {
      let response: Response;
      try {
        response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
          method: "POST",
          signal: AbortSignal.timeout(10_000),
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: { raw: rawMimeBase64Url },
          }),
        });
      } catch (error) {
        throw classifyOAuthRefreshError(error);
      }

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw parseGmailApiError(response.status, text, { operation: "create_draft" });
      }

      const data = (await response.json()) as { id?: string };
      if (!data.id) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not confirm draft creation");
      }
      return { draftId: data.id };
    },

    async listRecentDrafts(
      accessToken: string,
      maxResults = 10,
    ): Promise<Array<{ draftId: string; subject: string | null }>> {
      let listRes: Response;
      try {
        listRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/drafts?maxResults=${Math.min(Math.max(maxResults, 1), 20)}`,
          {
            method: "GET",
            signal: AbortSignal.timeout(10_000),
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
      } catch (error) {
        throw classifyOAuthRefreshError(error);
      }

      if (!listRes.ok) {
        const text = await listRes.text().catch(() => "");
        throw parseGmailApiError(listRes.status, text, { operation: "list_drafts" });
      }

      const listData = (await listRes.json()) as { drafts?: Array<{ id?: string }> };
      const draftIds = (listData.drafts ?? []).map((d) => d.id).filter((id): id is string => Boolean(id));
      const results: Array<{ draftId: string; subject: string | null }> = [];

      for (const draftId of draftIds.slice(0, 10)) {
        try {
          const detailRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}?format=metadata&metadataHeaders=Subject`,
            {
              method: "GET",
              signal: AbortSignal.timeout(8_000),
              headers: { Authorization: `Bearer ${accessToken}` },
            },
          );
          if (!detailRes.ok) continue;
          const detail = (await detailRes.json()) as {
            message?: { payload?: { headers?: Array<{ name?: string; value?: string }> } };
          };
          const subjectHeader = detail.message?.payload?.headers?.find(
            (h) => h.name?.toLowerCase() === "subject",
          )?.value;
          results.push({ draftId, subject: subjectHeader ?? null });
        } catch {
          // Skip transient detail read error for individual drafts.
        }
      }
      return results;
    },

    async sendMessage(
      accessToken: string,
      rawMimeBase64Url: string,
    ): Promise<{ messageId: string; threadId: string | null }> {
      let response: Response;
      try {
        response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
          signal: AbortSignal.timeout(10_000),
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw: rawMimeBase64Url }),
        });
      } catch (error) {
        throw classifyOAuthRefreshError(error);
      }

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw parseGmailApiError(response.status, text, { operation: "send_message" });
      }

      const data = (await response.json()) as { id?: string; threadId?: string };
      if (!data.id) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not confirm email delivery");
      }
      return { messageId: data.id, threadId: data.threadId ?? null };
    },

    async revokeToken(token: string): Promise<void> {
      const client = createClient();
      await client.revokeToken(token);
    },
  };
}

interface GmailStatePayload {
  sub: string;
  type: "gmail_oauth_state";
}

export class GmailService {
  private readonly inFlightRefreshes = new Map<
    string,
    Promise<{ connection: GmailConnectionEntity; accessToken: string }>
  >();
  private readonly reconnectRequiredReasons = new Map<string, string>();
  private readonly inFlightDrafts = new Map<string, Promise<GmailDraftResponse>>();
  private readonly ambiguousDraftKeys = new Map<string, { subject: string }>();
  private readonly inFlightSends = new Map<string, Promise<GmailSendResponse>>();

  constructor(
    private readonly repo: GmailRepository,
    private readonly config: GmailOAuthConfig,
    private readonly oauthAdapter: GmailOAuthAdapter,
    private readonly authRepo?: AuthRepository,
    private readonly jobsRepo?: JobsRepository,
  ) {}

  private async assertNotDemoUser(userId: string): Promise<void> {
    if (!this.authRepo) return;
    const user = await this.authRepo.findUserById(userId);
    if (user?.isDemo) {
      throw new AppError(
        403,
        "DEMO_RESTRICTED",
        "Gmail connection and real email delivery are disabled in the Demo account.",
      );
    }
  }

  private async verifyOwnedJobId(userId: string, jobId?: string): Promise<string | null> {
    if (!jobId) return null;
    if (!this.jobsRepo) return jobId;
    const job = await this.jobsRepo.findById(userId, jobId);
    if (!job) {
      throw new AppError(404, "JOB_NOT_FOUND", "Referenced job was not found");
    }
    return job.id;
  }

  get frontendSettingsUrl(): string {
    return `${this.config.frontendUrl.replace(/\/+$/, "")}/settings`;
  }

  private assertConfigured(): void {
    const missing = getMissingGmailEnvVars(this.config);
    if (missing.length > 0) {
      console.error(`[gmail.oauth] misconfigured missingCount=${missing.length}`);
      throw new AppError(
        503,
        "GMAIL_NOT_CONFIGURED",
        "Gmail connection is currently unavailable. Please try again later.",
      );
    }
    const errors = getGmailConfigValidationErrors(this.config);
    if (errors.length > 0) {
      console.error(`[gmail.oauth] config_invalid count=${errors.length}`);
      throw new AppError(
        503,
        "GMAIL_OAUTH_MISCONFIGURED",
        "Gmail connection is currently unavailable. Please try again later.",
      );
    }
  }

  private hasRequiredScope(connection: GmailConnectionEntity, requiredScope: string): boolean {
    const granted = new Set(connection.scope.split(/\s+/).filter(Boolean));
    return granted.has(requiredScope);
  }

  private hasAllGmailScopes(connection: GmailConnectionEntity): boolean {
    return (
      this.hasRequiredScope(connection, GMAIL_COMPOSE_SCOPE) &&
      this.hasRequiredScope(connection, GMAIL_SEND_SCOPE)
    );
  }

  private isTokenExpiredOrSoon(tokenExpiresAt: Date | null): boolean {
    return !tokenExpiresAt || tokenExpiresAt.getTime() - Date.now() <= TOKEN_EXPIRY_BUFFER_MS;
  }

  private async runSingleFlightRefresh(
    userId: string,
    connection: GmailConnectionEntity,
  ): Promise<{ connection: GmailConnectionEntity; accessToken: string }> {
    const existingFlight = this.inFlightRefreshes.get(userId);
    if (existingFlight) {
      return existingFlight;
    }

    const task = (async () => {
      if (!connection.refreshTokenEncrypted?.trim()) {
        const msg =
          "Your Gmail access token expired and no refresh token is available. Please reconnect Gmail in Settings.";
        this.reconnectRequiredReasons.set(userId, msg);
        throw new AppError(401, "GMAIL_RECONNECT_REQUIRED", msg);
      }

      let decryptedRefresh: string;
      try {
        decryptedRefresh = safeDecryptSecret(
          connection.refreshTokenEncrypted,
          this.config.encryptionKey,
        );
      } catch (decryptErr) {
        if (decryptErr instanceof AppError && decryptErr.code === "GMAIL_RECONNECT_REQUIRED") {
          this.reconnectRequiredReasons.set(userId, decryptErr.message);
        }
        throw decryptErr;
      }

      let refreshed: RefreshedGmailTokens;
      try {
        refreshed = await this.oauthAdapter.refreshAccessToken(decryptedRefresh);
      } catch (rawError) {
        const classified = classifyOAuthRefreshError(rawError);
        if (
          classified.code === "GMAIL_RECONNECT_REQUIRED" ||
          classified.code === "GMAIL_MISSING_SCOPE"
        ) {
          this.reconnectRequiredReasons.set(userId, classified.message);
        }
        throw classified;
      }

      const incomingRefresh = refreshed.refreshToken?.trim();
      const updated = await this.repo.upsert(userId, {
        gmailEmail: connection.gmailEmail,
        accessTokenEncrypted: encryptSecret(refreshed.accessToken, this.config.encryptionKey),
        refreshTokenEncrypted: incomingRefresh
          ? encryptSecret(incomingRefresh, this.config.encryptionKey)
          : connection.refreshTokenEncrypted,
        scope: connection.scope,
        tokenExpiresAt: refreshed.expiresAt,
      });

      this.reconnectRequiredReasons.delete(userId);
      return { connection: updated, accessToken: refreshed.accessToken };
    })();

    this.inFlightRefreshes.set(userId, task);
    try {
      return await task;
    } finally {
      this.inFlightRefreshes.delete(userId);
    }
  }

  private async ensureValidAccessToken(
    userId: string,
    requiredScope: string,
    options?: { forceRefresh?: boolean },
  ): Promise<{ connection: GmailConnectionEntity; accessToken: string }> {
    this.assertConfigured();

    const connection = await this.repo.findByUserId(userId);
    if (!connection) {
      throw new AppError(
        409,
        "GMAIL_NOT_CONNECTED",
        "Connect your Gmail account from Settings to send emails and save drafts directly to Gmail.",
      );
    }

    if (!this.hasRequiredScope(connection, requiredScope)) {
      const msg =
        "Your Gmail connection is missing the required permission. Please reconnect Gmail in Settings.";
      this.reconnectRequiredReasons.set(userId, msg);
      throw new AppError(403, "GMAIL_MISSING_SCOPE", msg);
    }

    if (!options?.forceRefresh && !this.isTokenExpiredOrSoon(connection.tokenExpiresAt)) {
      return {
        connection,
        accessToken: safeDecryptSecret(connection.accessTokenEncrypted, this.config.encryptionKey),
      };
    }

    return this.runSingleFlightRefresh(userId, connection);
  }

  async getStatus(userId: string): Promise<GmailConnectionStatusDTO> {
    const missingEnvVars = getMissingGmailEnvVars(this.config);
    const configErrors = getGmailConfigValidationErrors(this.config);
    const canonicalRedirectUri = getCanonicalGmailRedirectUri(this.config);
    const connection = await this.repo.findByUserId(userId);

    let needsReconnect = false;
    let reconnectReason: string | null = null;
    let hasRequiredScopes = false;

    if (connection) {
      hasRequiredScopes = this.hasAllGmailScopes(connection);
      const trackedReason = this.reconnectRequiredReasons.get(userId);
      if (trackedReason) {
        needsReconnect = true;
        reconnectReason = trackedReason;
      } else if (!hasRequiredScopes) {
        needsReconnect = true;
        reconnectReason =
          "Your Gmail connection is missing required draft or send permissions. Please reconnect Gmail in Settings.";
      } else if (
        !connection.refreshTokenEncrypted?.trim() &&
        this.isTokenExpiredOrSoon(connection.tokenExpiresAt)
      ) {
        needsReconnect = true;
        reconnectReason =
          "Your Gmail access token expired and offline access is unavailable. Please reconnect Gmail in Settings.";
      }
    }

    return {
      configured: missingEnvVars.length === 0 && configErrors.length === 0,
      missingEnvVars,
      redirectUri: canonicalRedirectUri || null,
      redirectUriValid: Boolean(canonicalRedirectUri) && configErrors.length === 0,
      configErrors,
      connected: Boolean(connection),
      needsReconnect,
      reconnectReason,
      hasRequiredScopes,
      gmailEmail: connection?.gmailEmail ?? null,
      scope: connection?.scope ?? null,
      connectedAt: connection ? connection.connectedAt.toISOString() : null,
    };
  }

  async listLogs(userId: string, limit = 50, jobId?: string): Promise<GmailMessageLogDTO[]> {
    const logs = this.repo.listLogs ? await this.repo.listLogs(userId, limit, jobId) : [];
    return logs.map((log) => ({
      id: log.id,
      jobId: log.jobId ?? null,
      action: log.action,
      gmailDraftId: log.gmailDraftId,
      gmailMessageId: log.gmailMessageId,
      recipientEmail: log.recipientEmail,
      cc: log.cc ?? [],
      bcc: log.bcc ?? [],
      subject: log.subject,
      createdAt: log.createdAt.toISOString(),
    }));
  }

  async createConnectUrl(userId: string): Promise<string> {
    await this.assertNotDemoUser(userId);
    this.assertConfigured();
    const state = jwt.sign(
      { sub: userId, type: "gmail_oauth_state" } satisfies GmailStatePayload,
      deriveGmailStateSecret(this.config.stateSecret),
      { algorithm: "HS256", expiresIn: "10m", jwtid: crypto.randomUUID() },
    );
    return this.oauthAdapter.buildAuthorizationUrl(state);
  }

  async handleCallback(params: { code?: string; state?: string }): Promise<{ gmailEmail: string }> {
    this.assertConfigured();
    if (!params.state || !params.code) {
      throw new AppError(400, "INVALID_OAUTH_CALLBACK", "Missing OAuth authorization code or state");
    }

    let payload: GmailStatePayload;
    try {
      const decoded = jwt.verify(params.state, deriveGmailStateSecret(this.config.stateSecret), {
        algorithms: ["HS256"],
      }) as Partial<GmailStatePayload>;
      if (decoded.type !== "gmail_oauth_state" || typeof decoded.sub !== "string" || !decoded.sub) {
        throw new Error("Invalid state payload");
      }
      payload = { sub: decoded.sub, type: "gmail_oauth_state" };
    } catch {
      throw new AppError(400, "INVALID_OAUTH_STATE", "Invalid or expired Gmail OAuth state token");
    }

    const tokens = await this.oauthAdapter.exchangeCode(params.code);
    const existing = await this.repo.findByUserId(payload.sub);
    const incomingRefresh = tokens.refreshToken?.trim();
    const isSameGmailAccount =
      existing &&
      existing.gmailEmail.trim().toLowerCase() === tokens.gmailEmail.trim().toLowerCase();
    const preservedRefreshEncrypted =
      isSameGmailAccount && existing.refreshTokenEncrypted?.trim()
        ? existing.refreshTokenEncrypted
        : null;

    if (!incomingRefresh && existing && !isSameGmailAccount) {
      // Never retain an unrelated Gmail account's refresh token when switching accounts.
      await this.repo.deleteByUserId(payload.sub);
    }

    await this.repo.upsert(payload.sub, {
      gmailEmail: tokens.gmailEmail,
      accessTokenEncrypted: encryptSecret(tokens.accessToken, this.config.encryptionKey),
      refreshTokenEncrypted: incomingRefresh
        ? encryptSecret(incomingRefresh, this.config.encryptionKey)
        : preservedRefreshEncrypted,
      scope: tokens.scope,
      tokenExpiresAt: tokens.expiresAt,
    });

    this.reconnectRequiredReasons.delete(payload.sub);
    return { gmailEmail: tokens.gmailEmail };
  }

  private async executeWithAccessTokenRetry<T>(
    userId: string,
    requiredScope: string,
    run: (context: { connection: GmailConnectionEntity; accessToken: string }) => Promise<T>,
  ): Promise<{ connection: GmailConnectionEntity; result: T }> {
    const initial = await this.ensureValidAccessToken(userId, requiredScope);
    try {
      const result = await run(initial);
      this.reconnectRequiredReasons.delete(userId);
      return { connection: initial.connection, result };
    } catch (error) {
      if (error instanceof AppError && error.code === "GMAIL_MISSING_SCOPE") {
        this.reconnectRequiredReasons.set(userId, error.message);
        throw error;
      }
      // On 401 UNAUTHENTICATED (stale/revoked access token despite unexpired timestamp), force one refresh.
      if (error instanceof AppError && error.code === "GMAIL_RECONNECT_REQUIRED") {
        const refreshed = await this.ensureValidAccessToken(userId, requiredScope, {
          forceRefresh: true,
        });
        try {
          const result = await run(refreshed);
          this.reconnectRequiredReasons.delete(userId);
          return { connection: refreshed.connection, result };
        } catch (retryErr) {
          if (
            retryErr instanceof AppError &&
            (retryErr.code === "GMAIL_RECONNECT_REQUIRED" || retryErr.code === "GMAIL_MISSING_SCOPE")
          ) {
            this.reconnectRequiredReasons.set(userId, retryErr.message);
          }
          throw retryErr;
        }
      }
      throw error;
    }
  }

  private attachRequestId(error: unknown, requestId: string): AppError {
    if (error instanceof AppError) {
      return error.requestId === requestId
        ? error
        : new AppError(error.statusCode, error.code, error.message, { requestId });
    }
    const classified = classifyOAuthRefreshError(error);
    return new AppError(classified.statusCode, classified.code, classified.message, { requestId });
  }

  async createDraft(userId: string, input: CreateGmailDraftRequest): Promise<GmailDraftResponse> {
    await this.assertNotDemoUser(userId);
    const verifiedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const requestId = crypto.randomUUID().slice(0, 12);

    const effectiveKey =
      input.idempotencyKey?.trim() ||
      crypto
        .createHash("sha256")
        .update(`${input.to}|${(input.cc ?? []).join(",")}|${(input.bcc ?? []).join(",")}|${input.subject}|${input.body}`)
        .digest("hex")
        .slice(0, 24);
    const flightKey = `${userId}:${effectiveKey}`;

    const inFlight = this.inFlightDrafts.get(flightKey);
    if (inFlight) {
      const firstResult = await inFlight;
      return { ...firstResult, deduplicated: true, requestId };
    }

    if (input.idempotencyKey) {
      const existingLog = await this.repo.findLogByIdempotencyKey(userId, input.idempotencyKey);
      if (existingLog && existingLog.action === "DRAFT" && existingLog.gmailDraftId) {
        const connection = await this.repo.findByUserId(userId);
        return {
          draftId: existingLog.gmailDraftId,
          gmailEmail: connection?.gmailEmail ?? "",
          createdAt: existingLog.createdAt.toISOString(),
          deduplicated: true,
          requestId,
        };
      }
    }

    const task = (async (): Promise<GmailDraftResponse> => {
      let connection: GmailConnectionEntity;
      let result: { draftId: string };

      const priorAmbiguous = this.ambiguousDraftKeys.get(flightKey);
      if (priorAmbiguous) {
        if (!this.oauthAdapter.listRecentDrafts) {
          throw new AppError(
            503,
            "GMAIL_DRAFT_STATUS_UNKNOWN",
            "Previous draft attempt timed out before confirmation. Please check your Gmail Drafts folder before retrying.",
            { requestId },
          );
        }

        const verified = await this.executeWithAccessTokenRetry(
          userId,
          GMAIL_COMPOSE_SCOPE,
          async ({ connection: activeConn, accessToken }) => {
            const drafts = await this.oauthAdapter.listRecentDrafts!(accessToken, 10);
            const expectedSubject = sanitizeHeader(priorAmbiguous.subject);
            const matched = drafts.find(
              (d) => d.subject !== null && sanitizeHeader(d.subject) === expectedSubject,
            );
            return { activeConn, matched };
          },
        ).catch((err) => {
          throw this.attachRequestId(err, requestId);
        });

        if (verified.result.matched) {
          this.ambiguousDraftKeys.delete(flightKey);
          const log = await this.repo.createLog({
            userId,
            jobId: verifiedJobId,
            action: "DRAFT",
            idempotencyKey: input.idempotencyKey ?? null,
            gmailDraftId: verified.result.matched.draftId,
            recipientEmail: input.to,
            cc: input.cc ?? [],
            bcc: input.bcc ?? [],
            subject: input.subject,
          });
          console.info(
            `[gmail.draft] requestId=${requestId} outcome=recovered_existing_draft draftId=${verified.result.matched.draftId}`,
          );
          return {
            draftId: verified.result.matched.draftId,
            gmailEmail: verified.connection.gmailEmail,
            createdAt: log.createdAt.toISOString(),
            deduplicated: true,
            requestId,
          };
        }
      }

      try {
        const executed = await this.executeWithAccessTokenRetry(
          userId,
          GMAIL_COMPOSE_SCOPE,
          ({ connection: activeConn, accessToken }) => {
            const rawMime = buildRawMimeMessage({
              from: activeConn.gmailEmail,
              to: input.to,
              cc: input.cc,
              bcc: input.bcc,
              subject: input.subject,
              textBody: input.body,
              htmlBody: input.htmlBody,
            });
            return this.oauthAdapter.createDraft(accessToken, rawMime);
          },
        );
        connection = executed.connection;
        result = executed.result;
        this.ambiguousDraftKeys.delete(flightKey);
      } catch (rawErr) {
        const errWithId = this.attachRequestId(rawErr, requestId);
        console.error(
          `[gmail.draft] requestId=${requestId} outcome=error code=${errWithId.code} status=${errWithId.statusCode}`,
        );
        if (
          errWithId.code === "GMAIL_TEMPORARILY_UNAVAILABLE" ||
          errWithId.code === "GMAIL_API_ERROR"
        ) {
          this.ambiguousDraftKeys.set(flightKey, { subject: input.subject });
        }
        throw errWithId;
      }

      console.info(
        `[gmail.draft] requestId=${requestId} outcome=created draftId=${result.draftId}`,
      );

      try {
        const log = await this.repo.createLog({
          userId,
          jobId: verifiedJobId,
          action: "DRAFT",
          idempotencyKey: input.idempotencyKey ?? null,
          gmailDraftId: result.draftId,
          recipientEmail: input.to,
          cc: input.cc ?? [],
          bcc: input.bcc ?? [],
          subject: input.subject,
        });

        return {
          draftId: result.draftId,
          gmailEmail: connection.gmailEmail,
          createdAt: log.createdAt.toISOString(),
          requestId,
        };
      } catch (err) {
        if (input.idempotencyKey && err instanceof AppError && err.code === "CONFLICT") {
          const raceLog = await this.repo.findLogByIdempotencyKey(userId, input.idempotencyKey);
          return {
            draftId: raceLog?.gmailDraftId ?? result.draftId,
            gmailEmail: connection.gmailEmail,
            createdAt: (raceLog?.createdAt ?? new Date()).toISOString(),
            deduplicated: true,
            requestId,
          };
        }
        throw err;
      }
    })();

    this.inFlightDrafts.set(flightKey, task);
    try {
      return await task;
    } finally {
      this.inFlightDrafts.delete(flightKey);
    }
  }

  async sendEmail(userId: string, input: SendGmailEmailRequest): Promise<GmailSendResponse> {
    await this.assertNotDemoUser(userId);
    const verifiedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const flightKey = `${userId}:${input.idempotencyKey}`;
    const inFlight = this.inFlightSends.get(flightKey);
    if (inFlight) {
      const firstResult = await inFlight;
      return { ...firstResult, deduplicated: true };
    }

    const existingLog = await this.repo.findLogByIdempotencyKey(userId, input.idempotencyKey);
    if (existingLog && existingLog.action === "SENT" && existingLog.gmailMessageId) {
      const connection = await this.repo.findByUserId(userId);
      return {
        messageId: existingLog.gmailMessageId,
        threadId: null,
        gmailEmail: connection?.gmailEmail ?? "",
        sentAt: existingLog.createdAt.toISOString(),
        deduplicated: true,
      };
    }

    const task = (async (): Promise<GmailSendResponse> => {
      // Only record SENT after Gmail confirms delivery.
      const { connection, result } = await this.executeWithAccessTokenRetry(
        userId,
        GMAIL_SEND_SCOPE,
        ({ connection: activeConn, accessToken }) => {
          const rawMime = buildRawMimeMessage({
            from: activeConn.gmailEmail,
            to: input.to,
            cc: input.cc,
            bcc: input.bcc,
            subject: input.subject,
            textBody: input.body,
            htmlBody: input.htmlBody,
          });
          return this.oauthAdapter.sendMessage(accessToken, rawMime);
        },
      );
      const { messageId, threadId } = result;

      try {
        const log = await this.repo.createLog({
          userId,
          jobId: verifiedJobId,
          action: "SENT",
          idempotencyKey: input.idempotencyKey,
          gmailMessageId: messageId,
          recipientEmail: input.to,
          cc: input.cc ?? [],
          bcc: input.bcc ?? [],
          subject: input.subject,
        });

        return {
          messageId,
          threadId,
          gmailEmail: connection.gmailEmail,
          sentAt: log.createdAt.toISOString(),
        };
      } catch (err) {
        if (err instanceof AppError && err.code === "CONFLICT") {
          const raceLog = await this.repo.findLogByIdempotencyKey(userId, input.idempotencyKey);
          return {
            messageId: raceLog?.gmailMessageId ?? messageId,
            threadId,
            gmailEmail: connection.gmailEmail,
            sentAt: (raceLog?.createdAt ?? new Date()).toISOString(),
            deduplicated: true,
          };
        }
        throw err;
      }
    })();

    this.inFlightSends.set(flightKey, task);
    try {
      return await task;
    } finally {
      this.inFlightSends.delete(flightKey);
    }
  }

  async disconnect(userId: string): Promise<void> {
    this.reconnectRequiredReasons.delete(userId);
    this.inFlightRefreshes.delete(userId);
    for (const key of this.ambiguousDraftKeys.keys()) {
      if (key.startsWith(`${userId}:`)) {
        this.ambiguousDraftKeys.delete(key);
      }
    }
    const existing = await this.repo.findByUserId(userId);
    if (!existing) return;

    if (this.config.encryptionKey) {
      try {
        const tokenToRevoke = existing.refreshTokenEncrypted?.trim()
          ? decryptSecret(existing.refreshTokenEncrypted, this.config.encryptionKey)
          : decryptSecret(existing.accessTokenEncrypted, this.config.encryptionKey);
        await this.oauthAdapter.revokeToken(tokenToRevoke);
      } catch {
        // Ignore upstream revocation failure so local disconnect still succeeds.
      }
    }

    await this.repo.deleteByUserId(userId);
  }
}
