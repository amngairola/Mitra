import crypto from "node:crypto";
import { Composio, ComposioToolInputRequiredError } from "@composio/core";
import type {
  ComposioConnectResponse,
  ComposioDiscoveredToolDTO,
  ComposioExecuteToolResponse,
  ComposioGmailConnectResponse,
  ComposioGmailConnectionState,
  ComposioGmailDraftDetailResponse,
  ComposioGmailDraftRequest,
  ComposioGmailDraftResponse,
  ComposioGmailSendDraftRequest,
  ComposioGmailSendRequest,
  ComposioGmailSendResponse,
  ComposioGmailStatusResponse,
  ComposioSearchToolsResponse,
  ComposioStatusResponse,
  ComposioToolkitDTO,
} from "@applyflow/shared";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import type {
  AuthRepository,
  ComposioConnectionEntity,
  ComposioConnectionRepository,
  ComposioConnectionStatusValue,
  GmailRepository,
  JobsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";

const GMAIL_AUTH_CONFIG_ID_REGEX = /^ac_[A-Za-z0-9_-]{4,}$/;
const GMAIL_DRAFT_CREATE_QUERY = "Create a Gmail draft for the connected user's account.";
const GMAIL_EMAIL_SEND_QUERY = "Send an email from the connected user's Gmail account.";
const GMAIL_DRAFT_GET_QUERY = "Retrieve a Gmail draft to verify its contents before sending.";

const VALID_CONNECTED_STATUSES = new Set<ComposioConnectionStatusValue>([
  "INITIATED",
  "INITIALIZING",
  "ACTIVE",
  "EXPIRED",
  "REVOKED",
  "INACTIVE",
  "FAILED",
  "DISCONNECTED",
]);

export interface ComposioAuthConfigInfo {
  id: string;
  name?: string;
  status?: string;
  isComposioManaged?: boolean;
  toolkit?: { slug?: string };
  credentials?: Record<string, unknown>;
}

export interface ComposioConnectedAccountInfo {
  id: string;
  status: string;
  isDisabled?: boolean;
  toolkit?: { slug?: string };
  authConfig?: {
    id?: string;
    isComposioManaged?: boolean;
    authScheme?: string;
  };
  state?: {
    val?: Record<string, unknown>;
  };
  data?: Record<string, unknown>;
}

export interface ComposioSessionLike {
  sessionId: string;
  toolkits(options?: { toolkits?: string[]; limit?: number }): Promise<{
    items: Array<{
      slug: string;
      name: string;
      isNoAuth: boolean;
      logo?: string;
      connection?: {
        isActive: boolean;
        connectedAccount?: {
          status: string;
          id: string;
        };
      };
    }>;
  }>;
  authorize(
    toolkit: string,
    options?: { callbackUrl?: string },
  ): Promise<{
    id?: string | null;
    status?: string | null;
    redirectUrl?: string | null;
  }>;
  search(params: { query: string; toolkits?: string[] }): Promise<{
    results: Array<{
      toolkits: string[];
      useCase: string;
      primaryToolSlugs: string[];
      relatedToolSlugs: string[];
      executionGuidance?: string;
      recommendedPlanSteps?: string[];
      knownPitfalls?: string[];
      planId?: string;
    }>;
    toolSchemas: Record<
      string,
      {
        toolkit: string;
        toolSlug: string;
        description?: string;
        inputSchema?: Record<string, unknown>;
      }
    >;
    nextStepsGuidance: string[];
  }>;
  execute(
    toolSlug: string,
    arguments_?: Record<string, unknown>,
    options?: { account?: string },
  ): Promise<{
    data: Record<string, unknown>;
    error: string | null;
    logId: string;
    resultType: "completed" | "failed" | "blocked";
  }>;
}

export interface ComposioClientAdapter {
  createSession(
    userId: string,
    options?: { authConfigs?: Record<string, string> },
  ): Promise<ComposioSessionLike>;
  useSession(sessionId: string): Promise<ComposioSessionLike>;
  getAuthConfig?(authConfigId: string): Promise<ComposioAuthConfigInfo>;
  listConnectedAccounts?(params: {
    userId: string;
    toolkit?: string;
    authConfigId?: string;
  }): Promise<ComposioConnectedAccountInfo[]>;
  getConnectedAccount?(connectedAccountId: string): Promise<ComposioConnectedAccountInfo>;
  deleteConnectedAccount?(connectedAccountId: string): Promise<void>;
}

interface ComposioStatePayload {
  sub: string;
  authConfigId: string;
  type: "composio_gmail_oauth_state";
}

function deriveComposioStateSecret(baseSecret: string): string {
  return crypto
    .createHmac("sha256", baseSecret)
    .update("applyflow:composio_gmail_oauth_state:v1")
    .digest("hex");
}

function normalizeStatusEnum(status?: string | null): ComposioConnectionStatusValue {
  const upper = (status ?? "").trim().toUpperCase() as ComposioConnectionStatusValue;
  return VALID_CONNECTED_STATUSES.has(upper) ? upper : "INITIATED";
}

function isTerminalReconnectStatus(status: ComposioConnectionStatusValue): boolean {
  return (
    status === "EXPIRED" ||
    status === "REVOKED" ||
    status === "INACTIVE" ||
    status === "FAILED"
  );
}

function isTransientNetworkFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const rec = error as { name?: unknown; code?: unknown; message?: unknown; cause?: { code?: unknown } };
  if (rec.name === "AbortError" || rec.name === "TimeoutError") return true;
  const code = String(rec.code ?? rec.cause?.code ?? "");
  if (["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"].includes(code)) {
    return true;
  }
  const msg = String(rec.message ?? "");
  return /timed?\s*out|network error|fetch failed|econnreset/i.test(msg);
}

function extractSafeConnectedEmail(account?: ComposioConnectedAccountInfo | null): string | null {
  if (!account) return null;
  const candidates = [
    account.state?.val?.email,
    account.state?.val?.userEmail,
    account.state?.val?.displayName,
    account.data?.email,
  ];
  for (const val of candidates) {
    if (typeof val === "string") {
      const trimmed = val.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return null;
}

function unwrapToolResponseData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!data || typeof data !== "object") return {};
  const nested = data.response_data;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return data;
}

function splitRecipients(to: string, extraRecipients?: string[]): {
  primaryRecipient: string;
  extraRecipients: string[];
  allRecipientsJoined: string;
} {
  const parts = to
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const extra = (extraRecipients ?? []).map((p) => p.trim()).filter(Boolean);
  const primaryRecipient = parts[0] ?? "";
  const remaining = [...parts.slice(1), ...extra];
  const combined = [primaryRecipient, ...remaining].filter(Boolean);
  return {
    primaryRecipient,
    extraRecipients: remaining,
    allRecipientsJoined: combined.join(", "),
  };
}

export function createDefaultComposioAdapter(apiKey: string): ComposioClientAdapter {
  const client = new Composio(apiKey ? { apiKey } : undefined);
  return {
    createSession: (userId, options) =>
      client.sessions.create(userId, {
        manageConnections: true,
        ...(options?.authConfigs && Object.keys(options.authConfigs).length > 0
          ? { authConfigs: options.authConfigs }
          : {}),
      }) as Promise<ComposioSessionLike>,
    useSession: (sessionId) => client.sessions.use(sessionId) as Promise<ComposioSessionLike>,
    getAuthConfig: async (authConfigId) => {
      const config = await client.authConfigs.get(authConfigId);
      return config as unknown as ComposioAuthConfigInfo;
    },
    listConnectedAccounts: async ({ userId, toolkit, authConfigId }) => {
      const res = await client.connectedAccounts.list({
        userIds: [userId],
        ...(toolkit ? { toolkitSlugs: [toolkit] } : {}),
        ...(authConfigId ? { authConfigIds: [authConfigId] } : {}),
      });
      return (res.items ?? []) as unknown as ComposioConnectedAccountInfo[];
    },
    getConnectedAccount: async (connectedAccountId) => {
      const res = await client.connectedAccounts.get(connectedAccountId);
      return res as unknown as ComposioConnectedAccountInfo;
    },
    deleteConnectedAccount: async (connectedAccountId) => {
      await client.connectedAccounts.delete(connectedAccountId);
    },
  };
}

export class ComposioService {
  private readonly sessionIdsByUser = new Map<string, string>();
  private readonly validatedAuthConfigs = new Set<string>();
  private readonly discoveredToolsBySession = new Map<string, Set<string>>();
  private readonly inFlightGmailDrafts = new Map<string, Promise<ComposioGmailDraftResponse>>();
  private readonly inFlightGmailSends = new Map<string, Promise<ComposioGmailSendResponse>>();
  private readonly ambiguousGmailSends = new Map<string, true>();
  private readonly adapter: ComposioClientAdapter | null;
  private readonly configured: boolean;
  private readonly gmailAuthConfigId: string;
  private readonly stateSecret: string;
  private readonly frontendUrl: string;
  private readonly composioRepo?: ComposioConnectionRepository;
  private readonly gmailRepo?: GmailRepository;
  private readonly jobsRepo?: JobsRepository;

  constructor(
    private readonly authRepo?: AuthRepository,
    options?: {
      apiKey?: string;
      gmailAuthConfigId?: string;
      stateSecret?: string;
      frontendUrl?: string;
      adapter?: ComposioClientAdapter;
      composioRepo?: ComposioConnectionRepository;
      gmailRepo?: GmailRepository;
      jobsRepo?: JobsRepository;
    },
  ) {
    const key = (options?.apiKey ?? env.COMPOSIO_API_KEY ?? "").trim();
    this.gmailAuthConfigId = (
      options?.gmailAuthConfigId ??
      env.COMPOSIO_GMAIL_AUTH_CONFIG_ID ??
      ""
    ).trim();
    this.stateSecret = options?.stateSecret ?? env.JWT_ACCESS_SECRET;
    this.frontendUrl = (options?.frontendUrl ?? env.frontendUrl).replace(/\/+$/, "");
    this.composioRepo = options?.composioRepo;
    this.gmailRepo = options?.gmailRepo;
    this.jobsRepo = options?.jobsRepo;

    if (options?.adapter) {
      this.adapter = options.adapter;
      this.configured = true;
    } else if (key) {
      this.adapter = createDefaultComposioAdapter(key);
      this.configured = true;
    } else {
      this.adapter = null;
      this.configured = false;
    }
  }

  get frontendSettingsUrl(): string {
    return `${this.frontendUrl}/settings`;
  }

  private getAdapter(): ComposioClientAdapter {
    if (!this.configured || !this.adapter) {
      throw new AppError(
        503,
        "COMPOSIO_NOT_CONFIGURED",
        "Composio integration is not configured on the server.",
      );
    }
    return this.adapter;
  }

  private getGmailAuthConfigValidationError(): { code: string; message: string } | null {
    if (!this.gmailAuthConfigId) {
      return {
        code: "COMPOSIO_GMAIL_AUTH_CONFIG_MISSING",
        message:
          "Custom Gmail Auth Config ID (COMPOSIO_GMAIL_AUTH_CONFIG_ID) is missing on the server.",
      };
    }
    if (!GMAIL_AUTH_CONFIG_ID_REGEX.test(this.gmailAuthConfigId)) {
      return {
        code: "COMPOSIO_GMAIL_AUTH_CONFIG_INVALID",
        message:
          "Custom Gmail Auth Config ID (COMPOSIO_GMAIL_AUTH_CONFIG_ID) must be a valid Composio Auth Config ID (ac_...).",
      };
    }
    return null;
  }

  private async assertGmailAuthConfigReady(): Promise<string> {
    const adapter = this.getAdapter();
    const formatError = this.getGmailAuthConfigValidationError();
    if (formatError) {
      throw new AppError(503, formatError.code, formatError.message);
    }

    const authConfigId = this.gmailAuthConfigId;
    if (this.validatedAuthConfigs.has(authConfigId) || !adapter.getAuthConfig) {
      return authConfigId;
    }

    let config: ComposioAuthConfigInfo;
    try {
      config = await adapter.getAuthConfig(authConfigId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load Gmail Auth Config.";
      console.error(`[composio.gmail] auth_config_lookup_failed reason=${msg}`);
      throw new AppError(
        503,
        "COMPOSIO_GMAIL_AUTH_CONFIG_INVALID",
        "Configured Gmail Auth Config could not be loaded or is invalid.",
      );
    }

    if (config.toolkit?.slug && config.toolkit.slug.toLowerCase() !== "gmail") {
      throw new AppError(
        503,
        "COMPOSIO_GMAIL_AUTH_CONFIG_INVALID",
        "Configured COMPOSIO_GMAIL_AUTH_CONFIG_ID does not belong to the Gmail toolkit.",
      );
    }
    if (config.status && config.status !== "ENABLED") {
      throw new AppError(
        503,
        "COMPOSIO_GMAIL_AUTH_CONFIG_INVALID",
        "Configured Gmail Auth Config is currently disabled in Composio.",
      );
    }
    if (config.isComposioManaged === true) {
      throw new AppError(
        503,
        "COMPOSIO_GMAIL_AUTH_CONFIG_INVALID",
        "Gmail must use your custom Google OAuth Auth Config rather than Composio Managed OAuth.",
      );
    }

    const rawScopes = config.credentials?.scopes;
    const scopesList = Array.isArray(rawScopes)
      ? rawScopes.map(String)
      : typeof rawScopes === "string"
        ? rawScopes.split(",").map((s) => s.trim())
        : [];
    if (scopesList.includes("https://mail.google.com/")) {
      console.warn(
        "[composio.gmail] custom auth config includes broad mailbox scope; gmail.compose + userinfo.email is recommended.",
      );
    }

    this.validatedAuthConfigs.add(authConfigId);
    return authConfigId;
  }

  private async assertNotDemoUser(userId: string): Promise<void> {
    if (!this.authRepo) return;
    const user = await this.authRepo.findUserById(userId);
    if (user?.isDemo) {
      throw new AppError(
        403,
        "DEMO_RESTRICTED",
        "Connecting external integrations and running tools is disabled in the Demo account.",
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

  private async getOrCreateSession(
    userId: string,
    options?: { requireGmailAuthConfig?: boolean },
  ): Promise<ComposioSessionLike> {
    const adapter = this.getAdapter();
    if (options?.requireGmailAuthConfig) {
      await this.assertGmailAuthConfigReady();
    }

    const authConfigs =
      this.gmailAuthConfigId && GMAIL_AUTH_CONFIG_ID_REGEX.test(this.gmailAuthConfigId)
        ? { gmail: this.gmailAuthConfigId }
        : undefined;
    const cacheKey = `${userId}::${authConfigs?.gmail ?? "default"}`;
    const cachedSessionId = this.sessionIdsByUser.get(cacheKey);
    if (cachedSessionId) {
      try {
        return await adapter.useSession(cachedSessionId);
      } catch {
        this.sessionIdsByUser.delete(cacheKey);
      }
    }

    const session = await adapter.createSession(
      userId,
      authConfigs ? { authConfigs } : undefined,
    );
    this.sessionIdsByUser.set(cacheKey, session.sessionId);
    return session;
  }

  async getStatus(userId: string, toolkitsFilter?: string[]): Promise<ComposioStatusResponse> {
    if (!this.configured || !this.adapter) {
      return {
        configured: false,
        sessionId: null,
        toolkits: [],
      };
    }

    const session = await this.getOrCreateSession(userId);
    const response = await session.toolkits({
      ...(toolkitsFilter && toolkitsFilter.length > 0 ? { toolkits: toolkitsFilter } : { limit: 20 }),
    });

    const dbGmailRecord = await this.composioRepo?.findByUserAndToolkit(userId, "gmail");

    const toolkits: ComposioToolkitDTO[] = (response.items ?? []).map((item) => {
      if (item.slug.toLowerCase() === "gmail") {
        // Never surface a Managed OAuth or mismatched authConfig connection as active for custom Gmail.
        if (this.getGmailAuthConfigValidationError() !== null) {
          return {
            slug: item.slug,
            name: item.name,
            logo: item.logo ?? null,
            isNoAuth: Boolean(item.isNoAuth),
            connected: false,
            connectedAccountId: null,
            connectionStatus: "CUSTOM_AUTH_CONFIG_REQUIRED",
          };
        }
        if (
          dbGmailRecord &&
          dbGmailRecord.authConfigId === this.gmailAuthConfigId &&
          dbGmailRecord.status !== "DISCONNECTED"
        ) {
          return {
            slug: item.slug,
            name: item.name,
            logo: item.logo ?? null,
            isNoAuth: Boolean(item.isNoAuth),
            connected: dbGmailRecord.status === "ACTIVE",
            connectedAccountId: dbGmailRecord.connectedAccountId,
            connectionStatus: dbGmailRecord.status,
          };
        }
      }

      return {
        slug: item.slug,
        name: item.name,
        logo: item.logo ?? null,
        isNoAuth: Boolean(item.isNoAuth),
        connected: Boolean(item.connection?.isActive),
        connectedAccountId: item.connection?.connectedAccount?.id ?? null,
        connectionStatus: item.connection?.connectedAccount?.status ?? null,
      };
    });

    return {
      configured: true,
      sessionId: session.sessionId,
      toolkits,
    };
  }

  async connectToolkit(
    userId: string,
    input: { toolkit: string; callbackUrl?: string },
  ): Promise<ComposioConnectResponse> {
    await this.assertNotDemoUser(userId);
    const slug = input.toolkit.trim().toLowerCase();

    if (slug === "gmail") {
      const gmailConnect = await this.connectGmail(userId, { callbackUrl: input.callbackUrl });
      return {
        sessionId: gmailConnect.sessionId,
        toolkit: "gmail",
        connectionRequestId: gmailConnect.connectionRequestId,
        status: gmailConnect.status,
        redirectUrl: gmailConnect.redirectUrl,
      };
    }

    const session = await this.getOrCreateSession(userId);
    const defaultCallback = `${this.frontendUrl}/settings?composio=connected&toolkit=${encodeURIComponent(slug)}`;
    const connectionRequest = await session.authorize(slug, {
      callbackUrl: input.callbackUrl ?? defaultCallback,
    });

    return {
      sessionId: session.sessionId,
      toolkit: slug,
      connectionRequestId: connectionRequest.id ?? null,
      status: connectionRequest.status ?? "INITIATED",
      redirectUrl: connectionRequest.redirectUrl ?? null,
    };
  }

  async searchTools(
    userId: string,
    input: { query: string; toolkits?: string[] },
  ): Promise<ComposioSearchToolsResponse> {
    await this.assertNotDemoUser(userId);
    const session = await this.getOrCreateSession(userId);
    const searchRes = await session.search({
      query: input.query,
      ...(input.toolkits && input.toolkits.length > 0 ? { toolkits: input.toolkits } : {}),
    });

    const tools: ComposioDiscoveredToolDTO[] = [];
    const seen = new Set<string>();

    for (const [slug, schema] of Object.entries(searchRes.toolSchemas ?? {})) {
      const toolSlug = schema.toolSlug || slug;
      if (seen.has(toolSlug)) continue;
      seen.add(toolSlug);
      tools.push({
        toolSlug,
        toolkit: schema.toolkit,
        description: schema.description ?? null,
        inputSchema: schema.inputSchema ?? null,
      });
    }

    for (const item of searchRes.results ?? []) {
      for (const slug of [...item.primaryToolSlugs, ...item.relatedToolSlugs]) {
        if (seen.has(slug)) continue;
        seen.add(slug);
        tools.push({
          toolSlug: slug,
          toolkit: item.toolkits[0] ?? "",
          description: item.useCase ?? null,
          inputSchema: null,
        });
      }
    }

    return {
      sessionId: session.sessionId,
      tools,
      guidance: searchRes.nextStepsGuidance ?? [],
    };
  }

  async executeTool(
    userId: string,
    input: { toolSlug: string; arguments?: Record<string, unknown>; account?: string },
  ): Promise<ComposioExecuteToolResponse> {
    await this.assertNotDemoUser(userId);
    const upperSlug = input.toolSlug.trim().toUpperCase();
    const isGmailTool = upperSlug.startsWith("GMAIL_");

    if (input.account) {
      await this.assertAccountOwnedByUser(userId, input.account, isGmailTool);
    }

    const session = await this.getOrCreateSession(userId, {
      requireGmailAuthConfig: isGmailTool,
    });

    try {
      const result = await session.execute(
        input.toolSlug,
        input.arguments ?? {},
        input.account ? { account: input.account } : undefined,
      );

      if (result.resultType === "blocked") {
        throw new AppError(
          403,
          "COMPOSIO_TOOL_BLOCKED",
          result.error || "Tool execution was blocked by session policy.",
        );
      }

      console.info(
        `[composio.execute] sessionId=${session.sessionId} tool=${input.toolSlug} resultType=${result.resultType} logId=${result.logId || "none"}`,
      );

      return {
        sessionId: session.sessionId,
        toolSlug: input.toolSlug,
        resultType: result.resultType,
        logId: result.logId,
        data: result.data ?? {},
        error: result.error ?? null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof ComposioToolInputRequiredError) {
        throw new AppError(
          409,
          "COMPOSIO_APPROVAL_REQUIRED",
          "This tool call requires user approval before executing.",
        );
      }
      const message =
        error instanceof Error ? error.message : "Failed to execute Composio tool.";
      console.error(
        `[composio.execute] sessionId=${session.sessionId} tool=${input.toolSlug} error=${message}`,
      );
      throw new AppError(502, "COMPOSIO_EXECUTION_FAILED", message);
    }
  }

  private async assertAccountOwnedByUser(
    userId: string,
    requestedAccountId: string,
    requireGmailCustomConfig: boolean,
  ): Promise<void> {
    const cleanAccountId = requestedAccountId.trim();
    if (!cleanAccountId) {
      throw new AppError(400, "COMPOSIO_INVALID_ACCOUNT", "Invalid connected account identifier.");
    }

    if (this.composioRepo) {
      const byAccount = await this.composioRepo.findByConnectedAccountId(cleanAccountId);
      if (byAccount && byAccount.userId !== userId) {
        throw new AppError(
          403,
          "COMPOSIO_ACCOUNT_FORBIDDEN",
          "You do not have permission to access that connected account.",
        );
      }
      if (byAccount && byAccount.userId === userId) {
        if (requireGmailCustomConfig && byAccount.authConfigId !== this.gmailAuthConfigId) {
          throw new AppError(
            403,
            "COMPOSIO_GMAIL_AUTH_CONFIG_MISMATCH",
            "Connected Gmail account does not belong to the configured custom OAuth app.",
          );
        }
        return;
      }
    }

    const adapter = this.getAdapter();
    if (adapter.listConnectedAccounts) {
      const ownedAccounts = await adapter.listConnectedAccounts({
        userId,
        ...(requireGmailCustomConfig
          ? { toolkit: "gmail", authConfigId: this.gmailAuthConfigId }
          : {}),
      });
      const match = ownedAccounts.find((acct) => acct.id === cleanAccountId);
      if (match) return;
    }

    throw new AppError(
      403,
      "COMPOSIO_ACCOUNT_FORBIDDEN",
      "Arbitrary connected-account identifiers are not allowed; use your own active connection.",
    );
  }

  private buildSignedCallbackUrl(userId: string, authConfigId: string, rawCallbackUrl?: string): string {
    const base =
      rawCallbackUrl?.trim() ||
      `${this.frontendUrl}/settings?composio=connected&toolkit=gmail`;
    const parsed = new URL(base);
    if (parsed.pathname.endsWith("/api/composio/gmail/callback")) {
      const stateToken = jwt.sign(
        {
          sub: userId,
          authConfigId,
          type: "composio_gmail_oauth_state",
        } satisfies ComposioStatePayload,
        deriveComposioStateSecret(this.stateSecret),
        { expiresIn: "10m" },
      );
      parsed.searchParams.set("state", stateToken);
    }
    return parsed.toString();
  }

  async connectGmail(
    userId: string,
    input?: { callbackUrl?: string },
  ): Promise<ComposioGmailConnectResponse> {
    await this.assertNotDemoUser(userId);
    const authConfigId = await this.assertGmailAuthConfigReady();
    const session = await this.getOrCreateSession(userId, { requireGmailAuthConfig: true });
    const callbackUrl = this.buildSignedCallbackUrl(userId, authConfigId, input?.callbackUrl);

    const connectionRequest = await session.authorize("gmail", { callbackUrl });
    const connectionRequestId = connectionRequest.id ?? null;
    const status = normalizeStatusEnum(connectionRequest.status ?? "INITIATED");

    if (this.composioRepo) {
      await this.composioRepo.upsert(userId, "gmail", {
        authConfigId,
        sessionId: session.sessionId,
        connectedAccountId: connectionRequestId,
        status,
        lastError: null,
        verifiedAt: null,
      });
    }

    console.info(
      `[composio.gmail.connect] sessionId=${session.sessionId} status=${status} hasRedirect=${Boolean(connectionRequest.redirectUrl)}`,
    );

    return {
      sessionId: session.sessionId,
      connectionRequestId,
      status,
      authorizationUrl: connectionRequest.redirectUrl ?? null,
      redirectUrl: connectionRequest.redirectUrl ?? null,
    };
  }

  private async resolveOwnedGmailAccountFromComposio(
    userId: string,
    authConfigId: string,
    requestedAccountId?: string | null,
    session?: ComposioSessionLike,
  ): Promise<ComposioConnectedAccountInfo | null> {
    const adapter = this.getAdapter();
    const dbRecord = await this.composioRepo?.findByUserAndToolkit(userId, "gmail");

    if (requestedAccountId) {
      const ownerRecord = await this.composioRepo?.findByConnectedAccountId(requestedAccountId);
      if (ownerRecord && ownerRecord.userId !== userId) {
        throw new AppError(
          403,
          "COMPOSIO_ACCOUNT_FORBIDDEN",
          "Connected account belongs to another user.",
        );
      }
    }

    let userAccounts: ComposioConnectedAccountInfo[] = [];
    if (adapter.listConnectedAccounts) {
      userAccounts = await adapter.listConnectedAccounts({
        userId,
        toolkit: "gmail",
        authConfigId,
      });
    }

    const candidateId =
      requestedAccountId ??
      (dbRecord?.authConfigId === authConfigId ? dbRecord.connectedAccountId : null);

    if (candidateId) {
      const matchedInUserList = userAccounts.find((a) => a.id === candidateId);
      if (matchedInUserList) {
        return matchedInUserList;
      }

      if (adapter.getConnectedAccount) {
        const fetched = await adapter.getConnectedAccount(candidateId);
        const toolkitMatches =
          !fetched.toolkit?.slug || fetched.toolkit.slug.toLowerCase() === "gmail";
        const authConfigMatches =
          !fetched.authConfig?.id || fetched.authConfig.id === authConfigId;
        const managedViolation = fetched.authConfig?.isComposioManaged === true;

        if (!toolkitMatches || !authConfigMatches || managedViolation) {
          throw new AppError(
            403,
            "COMPOSIO_GMAIL_AUTH_CONFIG_MISMATCH",
            "Connected Gmail account does not match the configured custom Google OAuth Auth Config.",
          );
        }

        // If adapter supports user-filtered list and candidate wasn't even owned in DB for this user,
        // reject to preserve strict user isolation.
        if (
          adapter.listConnectedAccounts &&
          dbRecord?.connectedAccountId !== candidateId
        ) {
          throw new AppError(
            403,
            "COMPOSIO_ACCOUNT_FORBIDDEN",
            "Connected account does not belong to the authenticated user.",
          );
        }
        return fetched;
      }
    }

    const activeAccount = userAccounts.find(
      (acct) => acct.status?.toUpperCase() === "ACTIVE" && !acct.isDisabled,
    );
    if (activeAccount) return activeAccount;
    if (userAccounts[0]) return userAccounts[0];

    if (session) {
      const toolkitsRes = await session.toolkits({ toolkits: ["gmail"] });
      const gmailItem = toolkitsRes.items.find((i) => i.slug.toLowerCase() === "gmail");
      if (gmailItem?.connection?.connectedAccount?.id) {
        return {
          id: gmailItem.connection.connectedAccount.id,
          status: gmailItem.connection.connectedAccount.status,
          isDisabled: !gmailItem.connection.isActive,
          toolkit: { slug: "gmail" },
          authConfig: { id: authConfigId, isComposioManaged: false },
        };
      }
    }

    return null;
  }

  private async syncGmailStatusFromAccount(
    userId: string,
    authConfigId: string,
    sessionId: string | null,
    account: ComposioConnectedAccountInfo | null,
    existingRecord: ComposioConnectionEntity | null,
  ): Promise<ComposioGmailStatusResponse> {
    if (!account) {
      if (existingRecord && existingRecord.authConfigId !== authConfigId) {
        return {
          configured: true,
          authConfigValid: true,
          configError: null,
          connected: false,
          needsReconnect: true,
          reconnectReason:
            "Your previous Gmail connection used a different OAuth configuration. Please reconnect Gmail.",
          status: "DISCONNECTED",
          connectedAccountId: null,
          sessionId,
          connectedEmail: existingRecord.connectedEmail,
          verifiedAt: null,
        };
      }
      return {
        configured: true,
        authConfigValid: true,
        configError: null,
        connected: false,
        needsReconnect: false,
        reconnectReason: null,
        status: existingRecord?.status ?? "NOT_CONNECTED",
        connectedAccountId: existingRecord?.connectedAccountId ?? null,
        sessionId: sessionId ?? existingRecord?.sessionId ?? null,
        connectedEmail: existingRecord?.connectedEmail ?? null,
        verifiedAt: existingRecord?.verifiedAt ? existingRecord.verifiedAt.toISOString() : null,
      };
    }

    const status = account.isDisabled ? "INACTIVE" : normalizeStatusEnum(account.status);
    const email = extractSafeConnectedEmail(account) ?? existingRecord?.connectedEmail ?? null;
    const isActive = status === "ACTIVE" && !account.isDisabled;
    const needsReconnect = isTerminalReconnectStatus(status);
    const reconnectReason = needsReconnect
      ? "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings."
      : null;

    const verifiedAt = isActive ? existingRecord?.verifiedAt ?? new Date() : null;

    if (this.composioRepo) {
      await this.composioRepo.upsert(userId, "gmail", {
        authConfigId,
        sessionId,
        connectedAccountId: account.id,
        status,
        connectedEmail: email,
        lastError: reconnectReason,
        verifiedAt,
      });
    }

    return {
      configured: true,
      authConfigValid: true,
      configError: null,
      connected: isActive,
      needsReconnect,
      reconnectReason,
      status,
      connectedAccountId: account.id,
      sessionId,
      connectedEmail: email,
      verifiedAt: verifiedAt ? verifiedAt.toISOString() : null,
    };
  }

  async verifyGmailConnection(
    userId: string,
    input?: { connectedAccountId?: string; status?: string },
  ): Promise<ComposioGmailStatusResponse> {
    await this.assertNotDemoUser(userId);
    const authConfigId = await this.assertGmailAuthConfigReady();
    const session = await this.getOrCreateSession(userId, { requireGmailAuthConfig: true });
    const existingRecord = (await this.composioRepo?.findByUserAndToolkit(userId, "gmail")) ?? null;

    const account = await this.resolveOwnedGmailAccountFromComposio(
      userId,
      authConfigId,
      input?.connectedAccountId,
      session,
    );

    if (!account) {
      throw new AppError(
        404,
        "COMPOSIO_GMAIL_CONNECTION_NOT_FOUND",
        "No pending or active Gmail connection was found for your account.",
      );
    }

    const synced = await this.syncGmailStatusFromAccount(
      userId,
      authConfigId,
      session.sessionId,
      account,
      existingRecord,
    );

    console.info(
      `[composio.gmail.verify] sessionId=${session.sessionId} status=${synced.status} connected=${synced.connected}`,
    );

    return synced;
  }

  async handleGmailCallback(input: {
    state?: string;
    connectedAccountId?: string;
    status?: string;
    error?: string;
  }): Promise<{ redirectUrl: string }> {
    const base = this.frontendSettingsUrl;
    if (input.error) {
      const reason =
        input.error === "access_denied"
          ? "Gmail permission request was cancelled."
          : "Unable to connect Gmail via Composio. Please try again.";
      const qs = new URLSearchParams({ composio: "error", toolkit: "gmail", reason });
      return { redirectUrl: `${base}?${qs.toString()}` };
    }

    if (!input.state) {
      const qs = new URLSearchParams({
        composio: "error",
        toolkit: "gmail",
        reason: "Missing OAuth callback verification state.",
      });
      return { redirectUrl: `${base}?${qs.toString()}` };
    }

    let decoded: ComposioStatePayload;
    try {
      decoded = jwt.verify(
        input.state,
        deriveComposioStateSecret(this.stateSecret),
      ) as ComposioStatePayload;
      if (decoded.type !== "composio_gmail_oauth_state" || !decoded.sub) {
        throw new Error("Invalid state payload");
      }
    } catch {
      const qs = new URLSearchParams({
        composio: "error",
        toolkit: "gmail",
        reason: "Your Gmail connection session expired. Please try connecting again.",
      });
      return { redirectUrl: `${base}?${qs.toString()}` };
    }

    try {
      const verified = await this.verifyGmailConnection(decoded.sub, {
        connectedAccountId: input.connectedAccountId,
        status: input.status,
      });

      if (!verified.connected) {
        const qs = new URLSearchParams({
          composio: "error",
          toolkit: "gmail",
          reason:
            verified.reconnectReason ??
            `Gmail connection is not active yet (status: ${verified.status}).`,
        });
        return { redirectUrl: `${base}?${qs.toString()}` };
      }

      const qs = new URLSearchParams({
        composio: "connected",
        toolkit: "gmail",
        status: "success",
      });
      return { redirectUrl: `${base}?${qs.toString()}` };
    } catch (error) {
      const reason =
        error instanceof AppError
          ? error.message
          : "Unable to verify your Gmail connection. Please try again.";
      const qs = new URLSearchParams({ composio: "error", toolkit: "gmail", reason });
      return { redirectUrl: `${base}?${qs.toString()}` };
    }
  }

  async getGmailStatus(userId: string): Promise<ComposioGmailStatusResponse> {
    if (!this.configured || !this.adapter) {
      return {
        configured: false,
        authConfigValid: false,
        configError: "Composio integration is not configured on the server.",
        connected: false,
        needsReconnect: false,
        reconnectReason: null,
        status: "NOT_CONNECTED",
        connectedAccountId: null,
        sessionId: null,
        connectedEmail: null,
        verifiedAt: null,
      };
    }

    const formatError = this.getGmailAuthConfigValidationError();
    const existingRecord = (await this.composioRepo?.findByUserAndToolkit(userId, "gmail")) ?? null;

    if (formatError) {
      return {
        configured: true,
        authConfigValid: false,
        configError: formatError.message,
        connected: false,
        needsReconnect: false,
        reconnectReason: null,
        status: "NOT_CONNECTED",
        connectedAccountId: null,
        sessionId: existingRecord?.sessionId ?? null,
        connectedEmail: null,
        verifiedAt: null,
      };
    }

    let authConfigId: string;
    try {
      authConfigId = await this.assertGmailAuthConfigReady();
    } catch (err) {
      return {
        configured: true,
        authConfigValid: false,
        configError:
          err instanceof AppError ? err.message : "Configured Gmail Auth Config is invalid.",
        connected: false,
        needsReconnect: false,
        reconnectReason: null,
        status: "NOT_CONNECTED",
        connectedAccountId: null,
        sessionId: existingRecord?.sessionId ?? null,
        connectedEmail: null,
        verifiedAt: null,
      };
    }

    try {
      const session = await this.getOrCreateSession(userId, { requireGmailAuthConfig: true });
      const account = await this.resolveOwnedGmailAccountFromComposio(
        userId,
        authConfigId,
        null,
        session,
      );
      return await this.syncGmailStatusFromAccount(
        userId,
        authConfigId,
        session.sessionId,
        account,
        existingRecord,
      );
    } catch (err) {
      if (isTransientNetworkFailure(err) && existingRecord?.status === "ACTIVE") {
        // Temporary provider/network issues should not erase an active persisted connection.
        return {
          configured: true,
          authConfigValid: true,
          configError: null,
          connected: existingRecord.authConfigId === authConfigId,
          needsReconnect: false,
          reconnectReason: null,
          status: existingRecord.status,
          connectedAccountId: existingRecord.connectedAccountId,
          sessionId: existingRecord.sessionId,
          connectedEmail: existingRecord.connectedEmail,
          verifiedAt: existingRecord.verifiedAt ? existingRecord.verifiedAt.toISOString() : null,
        };
      }
      throw err;
    }
  }

  async disconnectGmail(userId: string): Promise<{ disconnected: boolean }> {
    await this.assertNotDemoUser(userId);
    const adapter = this.getAdapter();
    const record = await this.composioRepo?.findByUserAndToolkit(userId, "gmail");
    const idsToDelete = new Set<string>();
    if (record?.connectedAccountId) {
      idsToDelete.add(record.connectedAccountId);
    }

    if (adapter.listConnectedAccounts && this.gmailAuthConfigId) {
      try {
        const accts = await adapter.listConnectedAccounts({
          userId,
          toolkit: "gmail",
          authConfigId: this.gmailAuthConfigId,
        });
        for (const acct of accts) {
          if (acct.id) idsToDelete.add(acct.id);
        }
      } catch {
        // Continue deleting known DB record cleanly if upstream list fails transiently.
      }
    }

    for (const accountId of idsToDelete) {
      if (adapter.deleteConnectedAccount) {
        try {
          await adapter.deleteConnectedAccount(accountId);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          if (!/404|not found/i.test(msg)) {
            console.warn(`[composio.gmail.disconnect] upstream_delete_warning=${msg}`);
          }
        }
      }
    }

    await this.composioRepo?.deleteByUserAndToolkit(userId, "gmail");
    return { disconnected: true };
  }

  private async requireActiveGmailSession(userId: string): Promise<{
    session: ComposioSessionLike;
    authConfigId: string;
    connectedAccountId: string;
    connectedEmail: string | null;
  }> {
    await this.assertNotDemoUser(userId);
    const authConfigId = await this.assertGmailAuthConfigReady();
    const session = await this.getOrCreateSession(userId, { requireGmailAuthConfig: true });
    const existingRecord = (await this.composioRepo?.findByUserAndToolkit(userId, "gmail")) ?? null;

    if (existingRecord && existingRecord.authConfigId !== authConfigId) {
      throw new AppError(
        401,
        "GMAIL_RECONNECT_REQUIRED",
        "Your Gmail connection used an older OAuth configuration. Please reconnect Gmail in Settings.",
      );
    }

    const account = await this.resolveOwnedGmailAccountFromComposio(
      userId,
      authConfigId,
      existingRecord?.connectedAccountId,
      session,
    );

    if (!account) {
      throw new AppError(
        409,
        "GMAIL_NOT_CONNECTED",
        "Connect your Gmail account in Settings before creating drafts or sending emails.",
      );
    }

    const synced = await this.syncGmailStatusFromAccount(
      userId,
      authConfigId,
      session.sessionId,
      account,
      existingRecord,
    );

    if (!synced.connected) {
      if (synced.needsReconnect) {
        throw new AppError(
          401,
          "GMAIL_RECONNECT_REQUIRED",
          synced.reconnectReason ||
            "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
        );
      }
      throw new AppError(
        409,
        "GMAIL_NOT_CONNECTED",
        "Your Gmail authorization is not active yet. Complete Gmail OAuth in Settings.",
      );
    }

    return {
      session,
      authConfigId,
      connectedAccountId: account.id,
      connectedEmail: synced.connectedEmail,
    };
  }

  private async discoverGmailToolViaSkill(
    session: ComposioSessionLike,
    useCaseQuery: string,
    requiredSlug: string,
  ): Promise<void> {
    let discoveredSet = this.discoveredToolsBySession.get(session.sessionId);
    if (discoveredSet?.has(requiredSlug)) {
      return;
    }

    const searchRes = await session.search({
      query: useCaseQuery,
      toolkits: ["gmail"],
    });

    if (!discoveredSet) {
      discoveredSet = new Set<string>();
      this.discoveredToolsBySession.set(session.sessionId, discoveredSet);
    }

    for (const key of Object.keys(searchRes.toolSchemas ?? {})) {
      discoveredSet.add(key);
    }
    for (const result of searchRes.results ?? []) {
      for (const slug of [...result.primaryToolSlugs, ...result.relatedToolSlugs]) {
        discoveredSet.add(slug);
      }
      if (result.recommendedPlanSteps?.length || result.knownPitfalls?.length) {
        console.info(
          `[composio.gmail.skill] planId=${result.planId ?? "none"} steps=${result.recommendedPlanSteps?.length ?? 0} pitfalls=${result.knownPitfalls?.length ?? 0}`,
        );
      }
    }

    if (!discoveredSet.has(requiredSlug)) {
      console.warn(
        `[composio.gmail.skill] expectedTool=${requiredSlug} not returned in search results for query="${useCaseQuery}"`,
      );
    }
  }

  private async handleComposioGmailExecutionError(
    userId: string,
    authConfigId: string,
    toolSlug: string,
    rawError: string | unknown,
  ): Promise<never> {
    const message =
      rawError instanceof Error ? rawError.message : typeof rawError === "string" ? rawError : "";
    const lower = message.toLowerCase();

    if (
      /access_token_scope_insufficient|insufficient_scope|insufficient authentication scopes|insufficientpermissions/i.test(
        lower,
      )
    ) {
      throw new AppError(
        403,
        "GMAIL_MISSING_SCOPE",
        "Your Gmail connection is missing required permissions (gmail.compose). Please reconnect Gmail in Settings.",
      );
    }

    if (/failed_precondition|failedprecondition|mail service not enabled/i.test(lower)) {
      throw new AppError(
        400,
        "GMAIL_ACCOUNT_UNSUPPORTED",
        "This Google account cannot perform that Gmail operation (mail service unavailable or precondition failed).",
      );
    }

    if (
      /invalid_grant|revoked|token expired|unauthenticated|\b401\b|invalid credentials|connection.*expired|connection.*revoked/i.test(
        lower,
      )
    ) {
      const existing = await this.composioRepo?.findByUserAndToolkit(userId, "gmail");
      if (this.composioRepo && existing) {
        await this.composioRepo.upsert(userId, "gmail", {
          authConfigId,
          sessionId: existing.sessionId,
          connectedAccountId: existing.connectedAccountId,
          status: "REVOKED",
          connectedEmail: existing.connectedEmail,
          lastError:
            "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
          verifiedAt: null,
        });
      }
      throw new AppError(
        401,
        "GMAIL_RECONNECT_REQUIRED",
        "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
      );
    }

    if (/\b429\b|ratelimitexceeded|userratelimitexceeded|quotaexceeded/i.test(lower)) {
      throw new AppError(
        429,
        "GMAIL_RATE_LIMITED",
        "Gmail rate limit or quota reached. Please wait a moment and try again.",
      );
    }

    if (/recipient|invalid to|invalid cc|invalid bcc|invalid header/i.test(lower)) {
      throw new AppError(
        400,
        "GMAIL_INVALID_RECIPIENT",
        "Gmail rejected one or more recipient addresses. Check To, CC, and BCC and try again.",
      );
    }

    if (isTransientNetworkFailure(rawError)) {
      throw new AppError(
        503,
        "GMAIL_TEMPORARILY_UNAVAILABLE",
        "Gmail is temporarily unavailable right now. Please try again in a moment.",
      );
    }

    console.error(`[composio.gmail] tool=${toolSlug} failed message=${message.slice(0, 200)}`);
    throw new AppError(
      502,
      "GMAIL_API_ERROR",
      message || "Unable to complete the Gmail operation through Composio.",
    );
  }

  async createGmailDraft(
    userId: string,
    input: ComposioGmailDraftRequest,
  ): Promise<ComposioGmailDraftResponse> {
    const ownedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const recipients = splitRecipients(input.to, input.extraRecipients);

    if (input.idempotencyKey && this.gmailRepo) {
      const existingLog = await this.gmailRepo.findLogByIdempotencyKey(
        userId,
        input.idempotencyKey,
      );
      if (existingLog?.gmailDraftId) {
        return {
          sessionId: "",
          logId: existingLog.id,
          draftId: existingLog.gmailDraftId,
          messageId: existingLog.gmailMessageId,
          threadId: null,
          displayUrl: null,
          connectedEmail: null,
          createdAt: existingLog.createdAt.toISOString(),
          deduplicated: true,
        };
      }
    }

    const flightKey = input.idempotencyKey ? `${userId}:${input.idempotencyKey}` : null;
    if (flightKey) {
      const existingFlight = this.inFlightGmailDrafts.get(flightKey);
      if (existingFlight) return existingFlight;
    }

    const task = (async (): Promise<ComposioGmailDraftResponse> => {
      const { session, authConfigId, connectedEmail } = await this.requireActiveGmailSession(userId);
      await this.discoverGmailToolViaSkill(
        session,
        GMAIL_DRAFT_CREATE_QUERY,
        "GMAIL_CREATE_EMAIL_DRAFT",
      );

      const isHtml = Boolean(input.isHtml ?? (input.htmlBody && input.htmlBody.trim().length > 0));
      const effectiveBody = isHtml && input.htmlBody?.trim() ? input.htmlBody : input.body;

      const args: Record<string, unknown> = {
        recipient_email: recipients.primaryRecipient,
        ...(recipients.extraRecipients.length > 0
          ? { extra_recipients: recipients.extraRecipients }
          : {}),
        ...(input.cc && input.cc.length > 0 ? { cc: input.cc } : {}),
        ...(input.bcc && input.bcc.length > 0 ? { bcc: input.bcc } : {}),
        subject: input.subject,
        body: effectiveBody,
        is_html: isHtml,
        include_signature: false,
        user_id: "me",
        ...(input.threadId ? { thread_id: input.threadId } : {}),
      };

      let result: Awaited<ReturnType<ComposioSessionLike["execute"]>>;
      try {
        result = await session.execute("GMAIL_CREATE_EMAIL_DRAFT", args);
      } catch (err) {
        return this.handleComposioGmailExecutionError(
          userId,
          authConfigId,
          "GMAIL_CREATE_EMAIL_DRAFT",
          err,
        );
      }

      if (result.resultType !== "completed" || result.error) {
        return this.handleComposioGmailExecutionError(
          userId,
          authConfigId,
          "GMAIL_CREATE_EMAIL_DRAFT",
          result.error || "Gmail draft creation failed.",
        );
      }

      const payload = unwrapToolResponseData(result.data);
      const draftId = typeof payload.id === "string" ? payload.id : "";
      if (!draftId) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not return a draft identifier.");
      }

      const messageObj =
        payload.message && typeof payload.message === "object"
          ? (payload.message as Record<string, unknown>)
          : null;
      const messageId = typeof messageObj?.id === "string" ? messageObj.id : null;
      const threadId = typeof messageObj?.threadId === "string" ? messageObj.threadId : null;
      const displayUrl =
        typeof payload.display_url === "string"
          ? payload.display_url
          : typeof result.data?.display_url === "string"
            ? result.data.display_url
            : null;

      await this.gmailRepo?.createLog({
        userId,
        jobId: ownedJobId,
        action: "DRAFT",
        idempotencyKey: input.idempotencyKey ?? null,
        gmailDraftId: draftId,
        gmailMessageId: messageId,
        recipientEmail: recipients.allRecipientsJoined,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject: input.subject,
      });

      console.info(
        `[composio.gmail.draft] sessionId=${session.sessionId} logId=${result.logId || "none"} draftId=${draftId}`,
      );

      return {
        sessionId: session.sessionId,
        logId: result.logId,
        draftId,
        messageId,
        threadId,
        displayUrl,
        connectedEmail,
        createdAt: new Date().toISOString(),
      };
    })();

    if (flightKey) {
      this.inFlightGmailDrafts.set(flightKey, task);
    }
    try {
      return await task;
    } finally {
      if (flightKey) {
        this.inFlightGmailDrafts.delete(flightKey);
      }
    }
  }

  async getGmailDraft(userId: string, draftId: string): Promise<ComposioGmailDraftDetailResponse> {
    const cleanDraftId = draftId.trim();
    if (!cleanDraftId) {
      throw new AppError(400, "GMAIL_BAD_REQUEST", "Draft ID is required.");
    }

    const { session, authConfigId } = await this.requireActiveGmailSession(userId);
    await this.discoverGmailToolViaSkill(session, GMAIL_DRAFT_GET_QUERY, "GMAIL_GET_DRAFT");

    let result: Awaited<ReturnType<ComposioSessionLike["execute"]>>;
    try {
      result = await session.execute("GMAIL_GET_DRAFT", {
        draft_id: cleanDraftId,
        user_id: "me",
        format: "full",
      });
    } catch (err) {
      return this.handleComposioGmailExecutionError(userId, authConfigId, "GMAIL_GET_DRAFT", err);
    }

    if (result.resultType !== "completed" || result.error) {
      return this.handleComposioGmailExecutionError(
        userId,
        authConfigId,
        "GMAIL_GET_DRAFT",
        result.error || "Unable to retrieve Gmail draft.",
      );
    }

    const payload = unwrapToolResponseData(result.data);
    const msg =
      payload.message && typeof payload.message === "object"
        ? (payload.message as Record<string, unknown>)
        : {};
    const preview =
      msg.preview && typeof msg.preview === "object"
        ? (msg.preview as Record<string, unknown>)
        : {};

    return {
      sessionId: session.sessionId,
      logId: result.logId,
      draftId: typeof payload.id === "string" ? payload.id : cleanDraftId,
      messageId: typeof msg.messageId === "string" ? msg.messageId : null,
      threadId: typeof msg.threadId === "string" ? msg.threadId : null,
      to: typeof msg.to === "string" ? msg.to : null,
      sender: typeof msg.sender === "string" ? msg.sender : null,
      subject:
        typeof msg.subject === "string"
          ? msg.subject
          : typeof preview.subject === "string"
            ? preview.subject
            : null,
      snippet: typeof preview.body === "string" ? preview.body : null,
      messageText: typeof msg.messageText === "string" ? msg.messageText : null,
      displayUrl: typeof payload.display_url === "string" ? payload.display_url : null,
    };
  }

  async sendGmailDraft(
    userId: string,
    draftId: string,
    input: ComposioGmailSendDraftRequest,
  ): Promise<ComposioGmailSendResponse> {
    if (input.approved !== true) {
      throw new AppError(
        400,
        "EXPLICIT_APPROVAL_REQUIRED",
        "Explicit user approval is required before sending a Gmail draft.",
      );
    }

    const cleanDraftId = draftId.trim();
    if (!cleanDraftId) {
      throw new AppError(400, "GMAIL_BAD_REQUEST", "Draft ID is required.");
    }

    const ownedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const flightKey = `${userId}:${input.idempotencyKey}`;

    if (this.gmailRepo) {
      const existing = await this.gmailRepo.findLogByIdempotencyKey(userId, input.idempotencyKey);
      if (existing) {
        if (existing.action === "SENT" && existing.gmailMessageId) {
          return {
            sessionId: "",
            logId: existing.id,
            draftId: existing.gmailDraftId ?? cleanDraftId,
            messageId: existing.gmailMessageId,
            threadId: null,
            displayUrl: null,
            connectedEmail: null,
            sentAt: existing.createdAt.toISOString(),
            deduplicated: true,
          };
        }
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "This request identifier was already used. Generate a new send request.",
        );
      }
    }

    if (this.ambiguousGmailSends.has(flightKey)) {
      throw new AppError(
        503,
        "GMAIL_SEND_OUTCOME_AMBIGUOUS",
        "The previous send attempt timed out before confirmation. Please check your Gmail Sent folder before retrying.",
      );
    }

    const existingFlight = this.inFlightGmailSends.get(flightKey);
    if (existingFlight) return existingFlight;

    const task = (async (): Promise<ComposioGmailSendResponse> => {
      const { session, authConfigId, connectedEmail } = await this.requireActiveGmailSession(userId);
      const draftDetails = await this.getGmailDraft(userId, cleanDraftId);
      if (!draftDetails.to?.trim()) {
        throw new AppError(
          400,
          "GMAIL_DRAFT_MISSING_RECIPIENT",
          "This draft does not have a recipient yet. Add a recipient before sending.",
        );
      }

      let result: Awaited<ReturnType<ComposioSessionLike["execute"]>>;
      try {
        result = await session.execute("GMAIL_SEND_DRAFT", {
          draft_id: cleanDraftId,
          user_id: "me",
        });
      } catch (err) {
        if (isTransientNetworkFailure(err)) {
          this.ambiguousGmailSends.set(flightKey, true);
          throw new AppError(
            503,
            "GMAIL_SEND_OUTCOME_AMBIGUOUS",
            "The Gmail send request timed out before confirmation. Check your Sent folder before retrying so the email is not sent twice.",
          );
        }
        return this.handleComposioGmailExecutionError(userId, authConfigId, "GMAIL_SEND_DRAFT", err);
      }

      if (result.resultType !== "completed" || result.error) {
        return this.handleComposioGmailExecutionError(
          userId,
          authConfigId,
          "GMAIL_SEND_DRAFT",
          result.error || "Gmail failed to send the draft.",
        );
      }

      const payload = unwrapToolResponseData(result.data);
      const messageId = typeof payload.id === "string" ? payload.id : "";
      if (!messageId) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not confirm sent message ID.");
      }
      const threadId = typeof payload.threadId === "string" ? payload.threadId : draftDetails.threadId;
      const displayUrl = typeof payload.display_url === "string" ? payload.display_url : null;

      await this.gmailRepo?.createLog({
        userId,
        jobId: ownedJobId,
        action: "SENT",
        idempotencyKey: input.idempotencyKey,
        gmailDraftId: cleanDraftId,
        gmailMessageId: messageId,
        recipientEmail: draftDetails.to,
        subject: draftDetails.subject ?? "(No subject)",
      });

      console.info(
        `[composio.gmail.send_draft] sessionId=${session.sessionId} logId=${result.logId || "none"} draftId=${cleanDraftId} messageId=${messageId}`,
      );

      return {
        sessionId: session.sessionId,
        logId: result.logId,
        draftId: cleanDraftId,
        messageId,
        threadId,
        displayUrl,
        connectedEmail,
        sentAt: new Date().toISOString(),
      };
    })();

    this.inFlightGmailSends.set(flightKey, task);
    try {
      return await task;
    } finally {
      this.inFlightGmailSends.delete(flightKey);
    }
  }

  async sendGmailEmail(
    userId: string,
    input: ComposioGmailSendRequest,
  ): Promise<ComposioGmailSendResponse> {
    if (input.approved !== true) {
      throw new AppError(
        400,
        "EXPLICIT_APPROVAL_REQUIRED",
        "Explicit user approval is required before sending an email.",
      );
    }

    const ownedJobId = await this.verifyOwnedJobId(userId, input.jobId);
    const recipients = splitRecipients(input.to, input.extraRecipients);
    const flightKey = `${userId}:${input.idempotencyKey}`;

    if (this.gmailRepo) {
      const existing = await this.gmailRepo.findLogByIdempotencyKey(userId, input.idempotencyKey);
      if (existing) {
        if (existing.action === "SENT" && existing.gmailMessageId) {
          return {
            sessionId: "",
            logId: existing.id,
            messageId: existing.gmailMessageId,
            threadId: null,
            displayUrl: null,
            connectedEmail: null,
            sentAt: existing.createdAt.toISOString(),
            deduplicated: true,
          };
        }
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "This request identifier was already used. Generate a new send request.",
        );
      }
    }

    if (this.ambiguousGmailSends.has(flightKey)) {
      throw new AppError(
        503,
        "GMAIL_SEND_OUTCOME_AMBIGUOUS",
        "The previous send attempt timed out before confirmation. Please check your Gmail Sent folder before retrying so the email is not sent twice.",
      );
    }

    const existingFlight = this.inFlightGmailSends.get(flightKey);
    if (existingFlight) return existingFlight;

    const task = (async (): Promise<ComposioGmailSendResponse> => {
      const { session, authConfigId, connectedEmail } = await this.requireActiveGmailSession(userId);
      await this.discoverGmailToolViaSkill(session, GMAIL_EMAIL_SEND_QUERY, "GMAIL_SEND_EMAIL");

      const isHtml = Boolean(input.isHtml ?? (input.htmlBody && input.htmlBody.trim().length > 0));
      const effectiveBody = isHtml && input.htmlBody?.trim() ? input.htmlBody : input.body;

      const args: Record<string, unknown> = {
        recipient_email: recipients.primaryRecipient,
        ...(recipients.extraRecipients.length > 0
          ? { extra_recipients: recipients.extraRecipients }
          : {}),
        ...(input.cc && input.cc.length > 0 ? { cc: input.cc } : {}),
        ...(input.bcc && input.bcc.length > 0 ? { bcc: input.bcc } : {}),
        subject: input.subject,
        body: effectiveBody,
        is_html: isHtml,
        include_signature: false,
        user_id: "me",
      };

      let result: Awaited<ReturnType<ComposioSessionLike["execute"]>>;
      try {
        // GMAIL_SEND_EMAIL is non-idempotent: never automatically retry after transient/timeout errors.
        result = await session.execute("GMAIL_SEND_EMAIL", args);
      } catch (err) {
        if (isTransientNetworkFailure(err)) {
          this.ambiguousGmailSends.set(flightKey, true);
          throw new AppError(
            503,
            "GMAIL_SEND_OUTCOME_AMBIGUOUS",
            "The Gmail send request timed out before confirmation. Please check your Gmail Sent folder before retrying.",
          );
        }
        return this.handleComposioGmailExecutionError(userId, authConfigId, "GMAIL_SEND_EMAIL", err);
      }

      if (result.resultType !== "completed" || result.error) {
        return this.handleComposioGmailExecutionError(
          userId,
          authConfigId,
          "GMAIL_SEND_EMAIL",
          result.error || "Gmail failed to send the email.",
        );
      }

      const payload = unwrapToolResponseData(result.data);
      const messageId = typeof payload.id === "string" ? payload.id : "";
      if (!messageId) {
        throw new AppError(502, "GMAIL_API_ERROR", "Gmail did not confirm sent message ID.");
      }
      const threadId = typeof payload.threadId === "string" ? payload.threadId : null;
      const displayUrl =
        typeof payload.display_url === "string"
          ? payload.display_url
          : typeof result.data?.display_url === "string"
            ? result.data.display_url
            : null;

      await this.gmailRepo?.createLog({
        userId,
        jobId: ownedJobId,
        action: "SENT",
        idempotencyKey: input.idempotencyKey,
        gmailMessageId: messageId,
        recipientEmail: recipients.allRecipientsJoined,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject: input.subject,
      });

      console.info(
        `[composio.gmail.send] sessionId=${session.sessionId} logId=${result.logId || "none"} messageId=${messageId}`,
      );

      return {
        sessionId: session.sessionId,
        logId: result.logId,
        messageId,
        threadId,
        displayUrl,
        connectedEmail,
        sentAt: new Date().toISOString(),
      };
    })();

    this.inFlightGmailSends.set(flightKey, task);
    try {
      return await task;
    } finally {
      this.inFlightGmailSends.delete(flightKey);
    }
  }
}
