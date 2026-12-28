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
  sendMessage(
    accessToken: string,
    rawMimeBase64Url: string,
  ): Promise<{ messageId: string; threadId: string | null }>;
  revokeToken(token: string): Promise<void>;
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeSubjectHeader(subject: string): string {
  const clean = sanitizeHeader(subject);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export function deriveGmailStateSecret(baseSecret: string): string {
  return crypto
    .createHmac("sha256", baseSecret)
    .update("applyflow:gmail_oauth_state:v1")
    .digest("hex");
}

function safeDecryptSecret(ciphertext: string, key: string): string {
  try {
    return decryptSecret(ciphertext, key);
  } catch {
    throw new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization could not be verified. Please reconnect Gmail in Settings.",
    );
  }
}

function buildRawMimeMessage(input: {
  from: string;
  to: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
}): string {
  const from = sanitizeHeader(input.from);
  const to = sanitizeHeader(input.to);
  const ccHeader = input.cc?.length ? `Cc: ${input.cc.map(sanitizeHeader).join(", ")}` : null;
  const bccHeader = input.bcc?.length ? `Bcc: ${input.bcc.map(sanitizeHeader).join(", ")}` : null;
  const subject = encodeSubjectHeader(input.subject);

  let mime: string;
  if (input.htmlBody && input.htmlBody.trim()) {
    const boundary = `mitraa_${crypto.randomBytes(12).toString("hex")}`;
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
      "Content-Transfer-Encoding: 8bit",
      "",
      input.textBody,
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      input.htmlBody,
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
      "Content-Transfer-Encoding: 8bit",
      "",
      input.textBody,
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

function parseGmailApiError(status: number, bodyText: string): AppError {
  if (
    status === 403 &&
    /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient_scope|Request had insufficient authentication scopes/i.test(
      bodyText,
    )
  ) {
    return new AppError(
      403,
      "GMAIL_MISSING_SCOPE",
      "Your Gmail connection does not have the required permissions. Please reconnect Gmail in Settings.",
    );
  }
  if (/invalid_grant/i.test(bodyText) || status === 401) {
    return new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
    );
  }
  if (status === 429 || status >= 500) {
    return new AppError(
      503,
      "GMAIL_TEMPORARILY_UNAVAILABLE",
      "Gmail is temporarily unavailable right now. Please try again in a moment.",
    );
  }
  return new AppError(
    502,
    "GMAIL_API_ERROR",
    "Gmail rejected the request. Please verify the recipient address and try again.",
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
        throw parseGmailApiError(response.status, text);
      }

      const data = (await response.json()) as { id?: string };
      if (!data.id) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not confirm draft creation");
      }
      return { draftId: data.id };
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
        throw parseGmailApiError(response.status, text);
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

  async createDraft(userId: string, input: CreateGmailDraftRequest): Promise<GmailDraftResponse> {
    await this.assertNotDemoUser(userId);
    const verifiedJobId = await this.verifyOwnedJobId(userId, input.jobId);

    const { connection, result } = await this.executeWithAccessTokenRetry(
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

    const log = await this.repo.createLog({
      userId,
      jobId: verifiedJobId,
      action: "DRAFT",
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
    };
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
