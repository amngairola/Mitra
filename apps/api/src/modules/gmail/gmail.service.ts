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

function parseGmailApiError(status: number, bodyText: string): AppError {
  if (status === 401 || status === 403 || /invalid_grant|UNAUTHENTICATED/i.test(bodyText)) {
    return new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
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
          refreshToken: credentials.refresh_token ?? null,
          expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
        };
      } catch {
        throw new AppError(
          401,
          "GMAIL_RECONNECT_REQUIRED",
          "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
        );
      }
    },

    async createDraft(accessToken: string, rawMimeBase64Url: string): Promise<{ draftId: string }> {
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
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
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw: rawMimeBase64Url }),
      });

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

  private async ensureValidAccessToken(
    userId: string,
    requiredScope: string,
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
      throw new AppError(
        403,
        "GMAIL_MISSING_SCOPE",
        "Your Gmail connection is missing the required permission. Please reconnect Gmail in Settings.",
      );
    }

    const isExpiredOrSoon =
      !connection.tokenExpiresAt ||
      connection.tokenExpiresAt.getTime() - Date.now() <= TOKEN_EXPIRY_BUFFER_MS;

    if (!isExpiredOrSoon) {
      return {
        connection,
        accessToken: safeDecryptSecret(connection.accessTokenEncrypted, this.config.encryptionKey),
      };
    }

    if (!connection.refreshTokenEncrypted) {
      throw new AppError(
        401,
        "GMAIL_RECONNECT_REQUIRED",
        "Your Gmail access token expired and no refresh token is available. Please reconnect Gmail in Settings.",
      );
    }

    const decryptedRefresh = safeDecryptSecret(
      connection.refreshTokenEncrypted,
      this.config.encryptionKey,
    );
    const refreshed = await this.oauthAdapter.refreshAccessToken(decryptedRefresh);

    const updated = await this.repo.upsert(userId, {
      gmailEmail: connection.gmailEmail,
      accessTokenEncrypted: encryptSecret(refreshed.accessToken, this.config.encryptionKey),
      refreshTokenEncrypted: refreshed.refreshToken
        ? encryptSecret(refreshed.refreshToken, this.config.encryptionKey)
        : connection.refreshTokenEncrypted,
      scope: connection.scope,
      tokenExpiresAt: refreshed.expiresAt,
    });

    return { connection: updated, accessToken: refreshed.accessToken };
  }

  async getStatus(userId: string): Promise<GmailConnectionStatusDTO> {
    const missingEnvVars = getMissingGmailEnvVars(this.config);
    const configErrors = getGmailConfigValidationErrors(this.config);
    const canonicalRedirectUri = getCanonicalGmailRedirectUri(this.config);
    const connection = await this.repo.findByUserId(userId);

    return {
      configured: missingEnvVars.length === 0 && configErrors.length === 0,
      missingEnvVars,
      redirectUri: canonicalRedirectUri || null,
      redirectUriValid: Boolean(canonicalRedirectUri) && configErrors.length === 0,
      configErrors,
      connected: Boolean(connection),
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

  private readonly inFlightSends = new Map<string, Promise<GmailSendResponse>>();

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

    await this.repo.upsert(payload.sub, {
      gmailEmail: tokens.gmailEmail,
      accessTokenEncrypted: encryptSecret(tokens.accessToken, this.config.encryptionKey),
      refreshTokenEncrypted: tokens.refreshToken
        ? encryptSecret(tokens.refreshToken, this.config.encryptionKey)
        : null,
      scope: tokens.scope,
      tokenExpiresAt: tokens.expiresAt,
    });

    return { gmailEmail: tokens.gmailEmail };
  }

  async createDraft(userId: string, input: CreateGmailDraftRequest): Promise<GmailDraftResponse> {
    await this.assertNotDemoUser(userId);
    const verifiedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const { connection, accessToken } = await this.ensureValidAccessToken(
      userId,
      GMAIL_COMPOSE_SCOPE,
    );

    const rawMime = buildRawMimeMessage({
      from: connection.gmailEmail,
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject: input.subject,
      textBody: input.body,
      htmlBody: input.htmlBody,
    });

    const { draftId } = await this.oauthAdapter.createDraft(accessToken, rawMime);

    const log = await this.repo.createLog({
      userId,
      jobId: verifiedJobId,
      action: "DRAFT",
      gmailDraftId: draftId,
      recipientEmail: input.to,
      cc: input.cc ?? [],
      bcc: input.bcc ?? [],
      subject: input.subject,
    });

    return {
      draftId,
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
      const { connection, accessToken } = await this.ensureValidAccessToken(
        userId,
        GMAIL_SEND_SCOPE,
      );

      const rawMime = buildRawMimeMessage({
        from: connection.gmailEmail,
        to: input.to,
        cc: input.cc,
        bcc: input.bcc,
        subject: input.subject,
        textBody: input.body,
        htmlBody: input.htmlBody,
      });

      // Only record SENT after Gmail confirms delivery.
      const { messageId, threadId } = await this.oauthAdapter.sendMessage(accessToken, rawMime);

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
    const existing = await this.repo.findByUserId(userId);
    if (!existing) return;

    if (this.config.encryptionKey) {
      try {
        const tokenToRevoke = existing.refreshTokenEncrypted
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
