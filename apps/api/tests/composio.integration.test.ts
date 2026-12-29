import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type {
  ComposioAuthConfigInfo,
  ComposioClientAdapter,
  ComposioConnectedAccountInfo,
  ComposioSessionLike,
} from "../src/modules/composio/composio.service.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "composio-test-access-secret-minimum-32-chars",
  refreshSecret: "composio-test-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

const CUSTOM_GMAIL_AC_ID = "ac_testCustomGmail01";

describe("Composio Platform & Custom Gmail OAuth Integration", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  function createMockAdapter(options?: {
    authConfigInfo?: Partial<ComposioAuthConfigInfo>;
    failNextSendWithTimeout?: boolean;
    failNextExecuteWithError?: string | null;
  }) {
    const createdSessions: Array<{
      userId: string;
      authConfigs?: Record<string, string>;
      sessionId: string;
    }> = [];
    const reusedSessionIds: string[] = [];
    const searchCalls: Array<{ sessionId: string; query: string }> = [];
    const executeCalls: Array<{
      sessionId: string;
      toolSlug: string;
      args: Record<string, unknown>;
      account?: string;
    }> = [];
    const deletedAccountIds: string[] = [];
    const accountsById = new Map<string, ComposioConnectedAccountInfo>();
    const accountIdsByUser = new Map<string, string[]>();
    let seq = 0;

    let failNextSendWithTimeout = Boolean(options?.failNextSendWithTimeout);
    let failNextExecuteWithError = options?.failNextExecuteWithError ?? null;

    const makeSession = (userId: string, sessionId: string): ComposioSessionLike => ({
      sessionId,
      async toolkits() {
        const userAcctIds = accountIdsByUser.get(userId) ?? [];
        const gmailAcct = userAcctIds
          .map((id) => accountsById.get(id))
          .find((a) => a && a.toolkit?.slug === "gmail");
        return {
          items: [
            {
              slug: "github",
              name: "GitHub",
              isNoAuth: false,
              connection: {
                isActive: true,
                connectedAccount: { id: `ca_gh_${userId}`, status: "ACTIVE" },
              },
            },
            {
              slug: "gmail",
              name: "Gmail",
              isNoAuth: false,
              connection: gmailAcct
                ? {
                    isActive: gmailAcct.status === "ACTIVE" && !gmailAcct.isDisabled,
                    connectedAccount: { id: gmailAcct.id, status: gmailAcct.status },
                  }
                : undefined,
            },
          ],
        };
      },
      async authorize(toolkit, opts) {
        seq += 1;
        const caId = `ca_${toolkit}_${userId}_${seq}`;
        if (toolkit === "gmail") {
          accountsById.set(caId, {
            id: caId,
            status: "INITIATED",
            isDisabled: false,
            toolkit: { slug: "gmail" },
            authConfig: {
              id: CUSTOM_GMAIL_AC_ID,
              isComposioManaged: false,
              authScheme: "OAUTH2",
            },
          });
          const existing = accountIdsByUser.get(userId) ?? [];
          accountIdsByUser.set(userId, [caId, ...existing]);
        }
        return {
          id: caId,
          status: "INITIATED",
          redirectUrl: `https://connect.composio.dev/link/ln_${caId}?cb=${encodeURIComponent(opts?.callbackUrl ?? "")}`,
        };
      },
      async search({ query }) {
        searchCalls.push({ sessionId, query });
        if (query.toLowerCase().includes("draft")) {
          return {
            results: [
              {
                toolkits: ["gmail"],
                useCase: query,
                primaryToolSlugs: query.toLowerCase().includes("retrieve")
                  ? ["GMAIL_GET_DRAFT"]
                  : ["GMAIL_CREATE_EMAIL_DRAFT"],
                relatedToolSlugs: ["GMAIL_SEND_DRAFT", "GMAIL_GET_DRAFT"],
                recommendedPlanSteps: ["Validate recipients and create or inspect draft_id"],
                knownPitfalls: ["Persist data.id as draft_id, not message.id"],
              },
            ],
            toolSchemas: {
              GMAIL_CREATE_EMAIL_DRAFT: {
                toolkit: "gmail",
                toolSlug: "GMAIL_CREATE_EMAIL_DRAFT",
                description: "Create a Gmail draft",
                inputSchema: { type: "object", properties: {} },
              },
              GMAIL_GET_DRAFT: {
                toolkit: "gmail",
                toolSlug: "GMAIL_GET_DRAFT",
                description: "Get a Gmail draft",
                inputSchema: { type: "object", properties: {} },
              },
            },
            nextStepsGuidance: [],
          };
        }
        if (query.toLowerCase().includes("send an email")) {
          return {
            results: [
              {
                toolkits: ["gmail"],
                useCase: query,
                primaryToolSlugs: ["GMAIL_SEND_EMAIL"],
                relatedToolSlugs: ["GMAIL_CREATE_EMAIL_DRAFT", "GMAIL_SEND_DRAFT"],
                planId: "plan_gmail_send",
                recommendedPlanSteps: ["Get explicit approval", "Execute GMAIL_SEND_EMAIL"],
                knownPitfalls: ["GMAIL_SEND_EMAIL is non-idempotent; never blindly retry"],
              },
            ],
            toolSchemas: {
              GMAIL_SEND_EMAIL: {
                toolkit: "gmail",
                toolSlug: "GMAIL_SEND_EMAIL",
                description: "Send an email",
                inputSchema: { type: "object", properties: {} },
              },
            },
            nextStepsGuidance: [],
          };
        }
        return {
          results: [
            {
              toolkits: ["github"],
              useCase: query,
              primaryToolSlugs: ["GITHUB_GET_THE_AUTHENTICATED_USER"],
              relatedToolSlugs: [],
            },
          ],
          toolSchemas: {
            GITHUB_GET_THE_AUTHENTICATED_USER: {
              toolkit: "github",
              toolSlug: "GITHUB_GET_THE_AUTHENTICATED_USER",
              description: "Get the authenticated GitHub user",
              inputSchema: { type: "object", properties: {} },
            },
          },
          nextStepsGuidance: [],
        };
      },
      async execute(toolSlug, args = {}, execOpts) {
        executeCalls.push({ sessionId, toolSlug, args, account: execOpts?.account });

        if (toolSlug === "BLOCKED_TOOL") {
          return {
            data: {},
            error: "Blocked by session policy",
            logId: "log_blocked",
            resultType: "blocked",
          };
        }

        if (failNextSendWithTimeout && (toolSlug === "GMAIL_SEND_EMAIL" || toolSlug === "GMAIL_SEND_DRAFT")) {
          failNextSendWithTimeout = false;
          throw Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
        }

        if (failNextExecuteWithError) {
          const err = failNextExecuteWithError;
          failNextExecuteWithError = null;
          return {
            data: {},
            error: err,
            logId: "log_err_01",
            resultType: "failed",
          };
        }

        if (toolSlug === "GMAIL_CREATE_EMAIL_DRAFT") {
          return {
            data: {
              id: "r_draft_123",
              display_url: "https://mail.google.com/mail/u/0/#drafts?compose=r_draft_123",
              message: {
                id: "msg_embedded_999",
                threadId: "thr_draft_123",
              },
            },
            error: null,
            logId: "log_draft_001",
            resultType: "completed",
          };
        }

        if (toolSlug === "GMAIL_GET_DRAFT") {
          return {
            data: {
              id: String(args.draft_id ?? "r_draft_123"),
              display_url: "https://mail.google.com/mail/u/0/#drafts",
              message: {
                messageId: "msg_embedded_999",
                threadId: "thr_draft_123",
                to: "recruiter@company.com",
                sender: `${userId}@gmail.com`,
                subject: "Application for Fullstack Role",
                messageText: "Hello team",
                preview: { subject: "Application for Fullstack Role", body: "Hello team" },
              },
            },
            error: null,
            logId: "log_get_draft_001",
            resultType: "completed",
          };
        }

        if (toolSlug === "GMAIL_SEND_DRAFT" || toolSlug === "GMAIL_SEND_EMAIL") {
          return {
            data: {
              response_data: {
                id: "msg_sent_555",
                threadId: "thr_sent_555",
                display_url: "https://mail.google.com/mail/u/0/#sent/msg_sent_555",
              },
            },
            error: null,
            logId: toolSlug === "GMAIL_SEND_DRAFT" ? "log_send_draft_001" : "log_send_email_001",
            resultType: "completed",
          };
        }

        return {
          data: { login: "amngairola", echoArgs: args },
          error: null,
          logId: "log_real_exec_001",
          resultType: "completed",
        };
      },
    });

    const adapter: ComposioClientAdapter = {
      async createSession(userId, opts) {
        const sessionId = `trs_${userId}`;
        createdSessions.push({ userId, authConfigs: opts?.authConfigs, sessionId });
        return makeSession(userId, sessionId);
      },
      async useSession(sessionId) {
        reusedSessionIds.push(sessionId);
        return makeSession(sessionId.replace(/^trs_/, ""), sessionId);
      },
      async getAuthConfig(authConfigId) {
        return {
          id: authConfigId,
          name: "Mitraa Custom Gmail",
          status: "ENABLED",
          isComposioManaged: false,
          toolkit: { slug: "gmail" },
          credentials: {
            scopes: [
              "https://www.googleapis.com/auth/gmail.compose",
              "https://www.googleapis.com/auth/userinfo.email",
            ],
          },
          ...options?.authConfigInfo,
        };
      },
      async listConnectedAccounts({ userId, toolkit, authConfigId }) {
        const ids = accountIdsByUser.get(userId) ?? [];
        return ids
          .map((id) => accountsById.get(id))
          .filter((acct): acct is ComposioConnectedAccountInfo => {
            if (!acct) return false;
            if (toolkit && acct.toolkit?.slug !== toolkit) return false;
            if (authConfigId && acct.authConfig?.id !== authConfigId) return false;
            return true;
          });
      },
      async getConnectedAccount(connectedAccountId) {
        const found = accountsById.get(connectedAccountId);
        if (!found) {
          throw new Error("Connected account not found");
        }
        return found;
      },
      async deleteConnectedAccount(connectedAccountId) {
        deletedAccountIds.push(connectedAccountId);
        accountsById.delete(connectedAccountId);
      },
    };

    return {
      adapter,
      createdSessions,
      reusedSessionIds,
      searchCalls,
      executeCalls,
      deletedAccountIds,
      setAccountState(
        userId: string,
        accountId: string,
        patch: Partial<ComposioConnectedAccountInfo>,
      ) {
        const current = accountsById.get(accountId);
        const updated: ComposioConnectedAccountInfo = {
          id: accountId,
          status: "ACTIVE",
          isDisabled: false,
          toolkit: { slug: "gmail" },
          authConfig: { id: CUSTOM_GMAIL_AC_ID, isComposioManaged: false },
          ...current,
          ...patch,
        };
        accountsById.set(accountId, updated);
        const existing = accountIdsByUser.get(userId) ?? [];
        if (!existing.includes(accountId)) {
          accountIdsByUser.set(userId, [accountId, ...existing]);
        }
      },
      setNextExecuteError(err: string | null) {
        failNextExecuteWithError = err;
      },
      triggerNextSendTimeout() {
        failNextSendWithTimeout = true;
      },
    };
  }

  async function registerUser(app: ReturnType<typeof createApp>, email: string, name: string) {
    const reg = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    return {
      userId: reg.body.user.id as string,
      auth: { Authorization: `Bearer ${reg.body.accessToken as string}` },
    };
  }

  it("requires authentication and scopes general Composio sessions to the authenticated user ID", async () => {
    const mock = createMockAdapter();
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      gmailRepository: stores.gmailRepository,
      jobsRepository: stores.jobsRepository,
      composioAdapter: mock.adapter,
      composioGmailAuthConfigId: CUSTOM_GMAIL_AC_ID,
      tokenConfig: TOKEN_CONFIG,
    });

    expect((await request(app).get("/api/composio/status")).status).toBe(401);

    const alice = await registerUser(app, "composio@example.com", "Alice");

    const status = await request(app).get("/api/composio/status").set(alice.auth);
    expect(status.status).toBe(200);
    expect(status.body.configured).toBe(true);
    expect(status.body.sessionId).toBe(`trs_${alice.userId}`);
    expect(mock.createdSessions[0]).toEqual({
      userId: alice.userId,
      authConfigs: { gmail: CUSTOM_GMAIL_AC_ID },
      sessionId: `trs_${alice.userId}`,
    });

    const connect = await request(app)
      .post("/api/composio/connect")
      .set(alice.auth)
      .send({ toolkit: "github" });
    expect(connect.status).toBe(200);
    expect(connect.body.redirectUrl).toContain("https://connect.composio.dev/link/ln_ca_github");
    expect(mock.reusedSessionIds).toEqual([`trs_${alice.userId}`]);

    const search = await request(app)
      .post("/api/composio/tools/search")
      .set(alice.auth)
      .send({ query: "get authenticated github user", toolkits: ["github"] });
    expect(search.status).toBe(200);
    expect(search.body.tools[0].toolSlug).toBe("GITHUB_GET_THE_AUTHENTICATED_USER");

    const exec = await request(app)
      .post("/api/composio/tools/execute")
      .set(alice.auth)
      .send({ toolSlug: "GITHUB_GET_THE_AUTHENTICATED_USER", arguments: {} });
    expect(exec.status).toBe(200);
    expect(exec.body.resultType).toBe("completed");
    expect(exec.body.logId).toBe("log_real_exec_001");
    expect(exec.body.data.login).toBe("amngairola");

    const blocked = await request(app)
      .post("/api/composio/tools/execute")
      .set(alice.auth)
      .send({ toolSlug: "BLOCKED_TOOL", arguments: {} });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("COMPOSIO_TOOL_BLOCKED");
  });

  it("reports configured=false and returns 503 when COMPOSIO_API_KEY is absent", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      composioApiKey: "",
      composioGmailAuthConfigId: "",
      tokenConfig: TOKEN_CONFIG,
    });

    const user = await registerUser(app, "nokey@example.com", "NoKey");

    const status = await request(app).get("/api/composio/status").set(user.auth);
    expect(status.status).toBe(200);
    expect(status.body.configured).toBe(false);
    expect(status.body.toolkits).toEqual([]);

    const connect = await request(app)
      .post("/api/composio/connect")
      .set(user.auth)
      .send({ toolkit: "github" });
    expect(connect.status).toBe(503);
    expect(connect.body.error.code).toBe("COMPOSIO_NOT_CONFIGURED");
  });

  it("rejects missing or Managed OAuth Gmail Auth Config ID without silently falling back", async () => {
    const mock = createMockAdapter();
    const missingApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      composioAdapter: mock.adapter,
      composioGmailAuthConfigId: "",
      tokenConfig: TOKEN_CONFIG,
    });
    const alice = await registerUser(missingApp, "missing-ac@example.com", "Alice");

    const gmailStatusMissing = await request(missingApp)
      .get("/api/composio/gmail/status")
      .set(alice.auth);
    expect(gmailStatusMissing.status).toBe(200);
    expect(gmailStatusMissing.body.authConfigValid).toBe(false);
    expect(gmailStatusMissing.body.connected).toBe(false);

    const connectMissing = await request(missingApp)
      .post("/api/composio/gmail/connect")
      .set(alice.auth)
      .send({});
    expect(connectMissing.status).toBe(503);
    expect(connectMissing.body.error.code).toBe("COMPOSIO_GMAIL_AUTH_CONFIG_MISSING");
    expect(mock.createdSessions).toHaveLength(0);

    // Reject generic /connect toolkit=gmail when custom auth config is missing
    const genericConnectMissing = await request(missingApp)
      .post("/api/composio/connect")
      .set(alice.auth)
      .send({ toolkit: "gmail" });
    expect(genericConnectMissing.status).toBe(503);
    expect(genericConnectMissing.body.error.code).toBe("COMPOSIO_GMAIL_AUTH_CONFIG_MISSING");

    // Reject Auth Config that points to Composio Managed OAuth
    const managedMock = createMockAdapter({
      authConfigInfo: { isComposioManaged: true },
    });
    const managedApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      composioAdapter: managedMock.adapter,
      composioGmailAuthConfigId: "ac_managedFallbackBlocked",
      tokenConfig: TOKEN_CONFIG,
    });

    const connectManaged = await request(managedApp)
      .post("/api/composio/gmail/connect")
      .set(alice.auth)
      .send({});
    expect(connectManaged.status).toBe(503);
    expect(connectManaged.body.error.code).toBe("COMPOSIO_GMAIL_AUTH_CONFIG_INVALID");
    expect(managedMock.createdSessions).toHaveLength(0);
  });

  it("handles full custom OAuth Gmail connect, callback verification, status, disconnect, and reconnect", async () => {
    const mock = createMockAdapter();
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      gmailRepository: stores.gmailRepository,
      composioAdapter: mock.adapter,
      composioGmailAuthConfigId: CUSTOM_GMAIL_AC_ID,
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await registerUser(app, "alice-flow@example.com", "Alice");

    // 1. Initiate custom OAuth Gmail connect using backend callback URL
    const connectRes = await request(app)
      .post("/api/composio/gmail/connect")
      .set(alice.auth)
      .send({ callbackUrl: "http://localhost:4000/api/composio/gmail/callback" });

    expect(connectRes.status).toBe(200);
    expect(connectRes.body.authorizationUrl).toContain("https://connect.composio.dev/link/");
    expect(mock.createdSessions[0]?.authConfigs).toEqual({ gmail: CUSTOM_GMAIL_AC_ID });

    const reqId = connectRes.body.connectionRequestId as string;
    const savedPending = await stores.composioRepository.findByUserAndToolkit(alice.userId, "gmail");
    expect(savedPending?.connectedAccountId).toBe(reqId);
    expect(savedPending?.status).toBe("INITIATED");
    expect(savedPending?.authConfigId).toBe(CUSTOM_GMAIL_AC_ID);

    // 2. Status before OAuth consent completes must NOT report connected
    const statusBefore = await request(app).get("/api/composio/gmail/status").set(alice.auth);
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.connected).toBe(false);
    expect(statusBefore.body.status).toBe("INITIATED");

    // 3. Simulate Google OAuth completion on Composio + signed backend callback redirect
    mock.setAccountState(alice.userId, reqId, {
      status: "ACTIVE",
      state: { val: { email: "alice.personal@gmail.com" } },
    });

    const authUrlObj = new URL(connectRes.body.authorizationUrl as string);
    const signedCallbackUrl = new URL(authUrlObj.searchParams.get("cb")!);
    const callbackRes = await request(app).get(
      `${signedCallbackUrl.pathname}${signedCallbackUrl.search}&connected_account_id=${encodeURIComponent(reqId)}&status=success`,
    );
    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.location).toContain("composio=connected");
    expect(callbackRes.headers.location).toContain("toolkit=gmail");

    // 4. Verify persisted ACTIVE state and email
    const statusAfter = await request(app).get("/api/composio/gmail/status").set(alice.auth);
    expect(statusAfter.status).toBe(200);
    expect(statusAfter.body.connected).toBe(true);
    expect(statusAfter.body.status).toBe("ACTIVE");
    expect(statusAfter.body.connectedEmail).toBe("alice.personal@gmail.com");
    expect(statusAfter.body.verifiedAt).toBeTruthy();

    // 5. Expired/revoked upstream state transitions to needsReconnect=true
    mock.setAccountState(alice.userId, reqId, { status: "REVOKED" });
    const statusRevoked = await request(app).get("/api/composio/gmail/status").set(alice.auth);
    expect(statusRevoked.status).toBe(200);
    expect(statusRevoked.body.connected).toBe(false);
    expect(statusRevoked.body.needsReconnect).toBe(true);
    expect(statusRevoked.body.status).toBe("REVOKED");

    // 6. Disconnect removes upstream connected account and DB row
    const disconnectRes = await request(app).delete("/api/composio/gmail/disconnect").set(alice.auth);
    expect(disconnectRes.status).toBe(204);
    expect(mock.deletedAccountIds).toContain(reqId);
    expect(await stores.composioRepository.findByUserAndToolkit(alice.userId, "gmail")).toBeNull();
  });

  it("enforces strict user isolation so a user cannot verify or use another user's Gmail connection", async () => {
    const mock = createMockAdapter();
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      gmailRepository: stores.gmailRepository,
      composioAdapter: mock.adapter,
      composioGmailAuthConfigId: CUSTOM_GMAIL_AC_ID,
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await registerUser(app, "alice-iso@example.com", "Alice");
    const bob = await registerUser(app, "bob-iso@example.com", "Bob");

    const aliceConnect = await request(app).post("/api/composio/gmail/connect").set(alice.auth).send({});
    const aliceConnId = aliceConnect.body.connectionRequestId as string;
    mock.setAccountState(alice.userId, aliceConnId, {
      status: "ACTIVE",
      state: { val: { email: "alice@gmail.com" } },
    });
    const verifyAlice = await request(app)
      .post("/api/composio/gmail/verify")
      .set(alice.auth)
      .send({ connectedAccountId: aliceConnId });
    expect(verifyAlice.status).toBe(200);
    expect(verifyAlice.body.connected).toBe(true);

    // Bob cannot verify/claim Alice's connectedAccountId
    const bobClaim = await request(app)
      .post("/api/composio/gmail/verify")
      .set(bob.auth)
      .send({ connectedAccountId: aliceConnId });
    expect(bobClaim.status).toBe(403);
    expect(bobClaim.body.error.code).toBe("COMPOSIO_ACCOUNT_FORBIDDEN");

    // Bob cannot execute tools using Alice's connectedAccountId
    const bobExecSpoof = await request(app)
      .post("/api/composio/tools/execute")
      .set(bob.auth)
      .send({
        toolSlug: "GMAIL_SEND_EMAIL",
        account: aliceConnId,
        arguments: { recipient_email: "victim@example.com", subject: "Hi", body: "Spoof" },
      });
    expect(bobExecSpoof.status).toBe(403);
    expect(bobExecSpoof.body.error.code).toBe("COMPOSIO_ACCOUNT_FORBIDDEN");

    // Bob's own Gmail status remains disconnected and cannot draft/send
    const bobDraft = await request(app)
      .post("/api/composio/gmail/drafts")
      .set(bob.auth)
      .send({ to: "hr@example.com", subject: "Hello", body: "World" });
    expect(bobDraft.status).toBe(409);
    expect(bobDraft.body.error.code).toBe("GMAIL_NOT_CONNECTED");
  });

  it("discovers Gmail tools via session.search, creates/verifies/sends drafts, sends approved emails, and handles safety errors", async () => {
    const mock = createMockAdapter();
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      composioRepository: stores.composioRepository,
      gmailRepository: stores.gmailRepository,
      jobsRepository: stores.jobsRepository,
      composioAdapter: mock.adapter,
      composioGmailAuthConfigId: CUSTOM_GMAIL_AC_ID,
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await registerUser(app, "alice-mail@example.com", "Alice");
    const connectRes = await request(app).post("/api/composio/gmail/connect").set(alice.auth).send({});
    const caId = connectRes.body.connectionRequestId as string;
    mock.setAccountState(alice.userId, caId, {
      status: "ACTIVE",
      state: { val: { email: "alice.sender@gmail.com" } },
    });
    await request(app).post("/api/composio/gmail/verify").set(alice.auth).send({ connectedAccountId: caId });

    // 1. Create draft (plain + multiple To recipients + HTML)
    const draftRes = await request(app)
      .post("/api/composio/gmail/drafts")
      .set(alice.auth)
      .send({
        to: "recruiter@company.com, hiring@company.com",
        cc: ["cc@company.com"],
        subject: "Application for Fullstack Role",
        body: "Hello team",
        htmlBody: "<p>Hello team</p>",
        isHtml: true,
        idempotencyKey: "cmp-draft-key-001",
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.draftId).toBe("r_draft_123");
    expect(draftRes.body.messageId).toBe("msg_embedded_999");
    expect(draftRes.body.threadId).toBe("thr_draft_123");
    expect(draftRes.body.logId).toBe("log_draft_001");
    expect(mock.searchCalls.some((s) => s.query.includes("Create a Gmail draft"))).toBe(true);
    expect(mock.executeCalls.find((c) => c.toolSlug === "GMAIL_CREATE_EMAIL_DRAFT")?.args).toMatchObject({
      recipient_email: "recruiter@company.com",
      extra_recipients: ["hiring@company.com"],
      cc: ["cc@company.com"],
      is_html: true,
      body: "<p>Hello team</p>",
      user_id: "me",
    });

    // 2. Get draft to verify contents before sending
    const getDraftRes = await request(app)
      .get("/api/composio/gmail/drafts/r_draft_123")
      .set(alice.auth);
    expect(getDraftRes.status).toBe(200);
    expect(getDraftRes.body.draftId).toBe("r_draft_123");
    expect(getDraftRes.body.to).toBe("recruiter@company.com");

    // 3. Sending draft without explicit approval is rejected
    const unapprovedDraftSend = await request(app)
      .post("/api/composio/gmail/drafts/r_draft_123/send")
      .set(alice.auth)
      .send({ idempotencyKey: "cmp-send-draft-001", approved: false });
    expect(unapprovedDraftSend.status).toBe(400);

    // 4. Send draft using draft_id (not embedded message_id)
    const sendDraftRes = await request(app)
      .post("/api/composio/gmail/drafts/r_draft_123/send")
      .set(alice.auth)
      .send({ idempotencyKey: "cmp-send-draft-001", approved: true });
    expect(sendDraftRes.status).toBe(200);
    expect(sendDraftRes.body.draftId).toBe("r_draft_123");
    expect(sendDraftRes.body.messageId).toBe("msg_sent_555");
    expect(sendDraftRes.body.threadId).toBe("thr_sent_555");
    expect(
      mock.executeCalls.find((c) => c.toolSlug === "GMAIL_SEND_DRAFT")?.args.draft_id,
    ).toBe("r_draft_123");

    // 5. Direct send requires explicit approval & discovers via session.search
    const sendDirectRes = await request(app)
      .post("/api/composio/gmail/send")
      .set(alice.auth)
      .send({
        to: "founder@startup.com",
        subject: "Quick Intro",
        body: "Hi Founder",
        idempotencyKey: "cmp-direct-send-001",
        approved: true,
      });
    expect(sendDirectRes.status).toBe(200);
    expect(sendDirectRes.body.messageId).toBe("msg_sent_555");
    expect(mock.searchCalls.some((s) => s.query.includes("Send an email"))).toBe(true);

    // 6. Insufficient scope & failed precondition errors map cleanly without retries
    mock.setNextExecuteError("403 ACCESS_TOKEN_SCOPE_INSUFFICIENT");
    const scopeErrRes = await request(app)
      .post("/api/composio/gmail/send")
      .set(alice.auth)
      .send({
        to: "founder@startup.com",
        subject: "Quick Intro",
        body: "Hi Founder",
        idempotencyKey: "cmp-direct-send-002",
        approved: true,
      });
    expect(scopeErrRes.status).toBe(403);
    expect(scopeErrRes.body.error.code).toBe("GMAIL_MISSING_SCOPE");

    mock.setNextExecuteError("400 FAILED_PRECONDITION: Mail service not enabled");
    const precondErrRes = await request(app)
      .post("/api/composio/gmail/drafts")
      .set(alice.auth)
      .send({
        to: "founder@startup.com",
        subject: "Quick Intro",
        body: "Hi Founder",
      });
    expect(precondErrRes.status).toBe(400);
    expect(precondErrRes.body.error.code).toBe("GMAIL_ACCOUNT_UNSUPPORTED");

    // 7. Timeout on GMAIL_SEND_EMAIL blocks blind retry with same idempotencyKey
    mock.triggerNextSendTimeout();
    const timeoutSend = await request(app)
      .post("/api/composio/gmail/send")
      .set(alice.auth)
      .send({
        to: "founder@startup.com",
        subject: "Timeout Test",
        body: "Checking safety",
        idempotencyKey: "cmp-timeout-send-001",
        approved: true,
      });
    expect(timeoutSend.status).toBe(503);
    expect(timeoutSend.body.error.code).toBe("GMAIL_SEND_OUTCOME_AMBIGUOUS");

    const blockedRetry = await request(app)
      .post("/api/composio/gmail/send")
      .set(alice.auth)
      .send({
        to: "founder@startup.com",
        subject: "Timeout Test",
        body: "Checking safety",
        idempotencyKey: "cmp-timeout-send-001",
        approved: true,
      });
    expect(blockedRetry.status).toBe(503);
    expect(blockedRetry.body.error.code).toBe("GMAIL_SEND_OUTCOME_AMBIGUOUS");
  });
});
