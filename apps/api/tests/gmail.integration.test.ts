import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  buildRawMimeMessage,
  classifyOAuthRefreshError,
  parseGmailApiError,
  type GmailOAuthAdapter,
  type GmailOAuthConfig,
} from "../src/modules/gmail/gmail.service.js";
import { AppError } from "../src/utils/appError.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { sanitizeGoogleAvatarUrl } from "../src/utils/googleAuth.js";
import { parseResumeText } from "../src/utils/resumeParser.js";
import { decryptSecret } from "../src/utils/tokenEncryption.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "gmail-test-access-secret-minimum-32-chars",
  refreshSecret: "gmail-test-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

const GMAIL_CONFIG: GmailOAuthConfig = {
  clientId: "test-client-id.apps.googleusercontent.com",
  clientSecret: "test-client-secret",
  redirectUri: "http://localhost:4000/api/gmail/callback",
  encryptionKey: "test-gmail-encryption-key-minimum-32-bytes",
  stateSecret: TOKEN_CONFIG.accessSecret,
  frontendUrl: "http://localhost:3000",
};

describe("ApplyFlow — Gmail OAuth, Delivery, Idempotency, Resume Separation & Avatar", () => {
  let stores: ReturnType<typeof createInMemoryStores>;
  let revokedTokens: string[];
  let draftsCreated: Array<{ accessToken: string; raw: string }>;
  let messagesSent: Array<{ accessToken: string; raw: string }>;
  let refreshCount: number;
  let expiresAtOnExchange: Date;
  let failRefreshAsRevoked: boolean;
  let refreshErrorToThrow: unknown;
  let exchangeRefreshTokenToReturn: string | null;
  let exchangeScopeToReturn: string;
  let refreshDelayMs: number;
  let draftErrorToThrowOnce: unknown;
  let listRecentDraftsResult: Array<{ draftId: string; subject: string | null }>;
  let sendErrorToThrowOnce: AppError | null;
  let app: ReturnType<typeof createApp>;

  const mockAdapter: GmailOAuthAdapter = {
    buildAuthorizationUrl(state) {
      const qs = new URLSearchParams({
        client_id: GMAIL_CONFIG.clientId,
        redirect_uri: GMAIL_CONFIG.redirectUri,
        access_type: "offline",
        prompt: "consent",
        scope:
          "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send",
        state,
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`;
    },
    async exchangeCode(code) {
      if (code !== "valid-oauth-code") {
        throw new Error("Invalid authorization code");
      }
      return {
        gmailEmail: "alice.gmail@example.com",
        accessToken: "ya29.secret-access-token-value",
        refreshToken: exchangeRefreshTokenToReturn,
        scope: exchangeScopeToReturn,
        expiresAt: expiresAtOnExchange,
      };
    },
    async refreshAccessToken() {
      refreshCount += 1;
      if (refreshDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, refreshDelayMs));
      }
      if (failRefreshAsRevoked) {
        throw new AppError(
          401,
          "GMAIL_RECONNECT_REQUIRED",
          "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
        );
      }
      if (refreshErrorToThrow) {
        throw refreshErrorToThrow;
      }
      return {
        accessToken: `ya29.refreshed-access-token-${refreshCount}`,
        refreshToken: null,
        expiresAt: new Date(Date.now() + 3600_000),
      };
    },
    async createDraft(accessToken, raw) {
      if (draftErrorToThrowOnce) {
        const err = draftErrorToThrowOnce;
        draftErrorToThrowOnce = null;
        throw err;
      }
      draftsCreated.push({ accessToken, raw });
      return { draftId: `draft-${draftsCreated.length}` };
    },
    async listRecentDrafts() {
      return listRecentDraftsResult;
    },
    async sendMessage(accessToken, raw) {
      if (sendErrorToThrowOnce) {
        const err = sendErrorToThrowOnce;
        sendErrorToThrowOnce = null;
        throw err;
      }
      messagesSent.push({ accessToken, raw });
      return { messageId: `msg-${messagesSent.length}`, threadId: `thr-${messagesSent.length}` };
    },
    async revokeToken(token) {
      revokedTokens.push(token);
    },
  };

  beforeEach(() => {
    stores = createInMemoryStores();
    revokedTokens = [];
    draftsCreated = [];
    messagesSent = [];
    refreshCount = 0;
    failRefreshAsRevoked = false;
    refreshErrorToThrow = null;
    exchangeRefreshTokenToReturn = "1//secret-refresh-token-value";
    exchangeScopeToReturn =
      "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send";
    refreshDelayMs = 0;
    draftErrorToThrowOnce = null;
    listRecentDraftsResult = [];
    sendErrorToThrowOnce = null;
    expiresAtOnExchange = new Date(Date.now() + 3600_000);

    app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: GMAIL_CONFIG,
      gmailOAuthAdapter: mockAdapter,
      tokenConfig: TOKEN_CONFIG,
      googleTokenVerifier: async () => ({
        googleId: "google-avatar-sub",
        email: "avatar.user@example.com",
        name: "Avatar User",
        emailVerified: true,
        avatarUrl: "https://lh3.googleusercontent.com/a/test-photo",
      }),
    });
  });

  async function registerUser(email: string, name: string) {
    const res = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    return {
      user: res.body.user as { id: string },
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  async function connectAliceGmail(auth: { Authorization: string }) {
    const connect = await request(app).get("/api/gmail/connect").set(auth);
    const state = new URL(connect.body.authorizationUrl as string).searchParams.get("state")!;
    await request(app).get(
      `/api/gmail/callback?code=valid-oauth-code&state=${encodeURIComponent(state)}`,
    );
  }

  it("requires authentication on status, connect, drafts, send, and disconnect endpoints", async () => {
    expect((await request(app).get("/api/gmail/status")).status).toBe(401);
    expect((await request(app).get("/api/gmail/connect")).status).toBe(401);
    expect((await request(app).post("/api/gmail/drafts").send({})).status).toBe(401);
    expect((await request(app).post("/api/gmail/send").send({})).status).toBe(401);
    expect((await request(app).delete("/api/gmail/disconnect")).status).toBe(401);
  });

  it("reports missing env vars cleanly without crashing when unconfigured", async () => {
    const unconfiguredApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: {
        ...GMAIL_CONFIG,
        clientSecret: "",
        encryptionKey: "",
      },
      gmailOAuthAdapter: mockAdapter,
      tokenConfig: TOKEN_CONFIG,
    });

    const reg = await request(unconfiguredApp).post("/api/auth/register").send({
      name: "Alice",
      email: "unconf@example.com",
      password: "StrongPassword123",
    });
    const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

    const status = await request(unconfiguredApp).get("/api/gmail/status").set(auth);
    expect(status.status).toBe(200);
    expect(status.body.configured).toBe(false);
    expect(status.body.missingEnvVars).toEqual([
      "GOOGLE_CLIENT_SECRET",
      "GMAIL_TOKEN_ENCRYPTION_KEY",
    ]);

    const connect = await request(unconfiguredApp).get("/api/gmail/connect").set(auth);
    expect(connect.status).toBe(503);
    expect(connect.body.error.code).toBe("GMAIL_NOT_CONNECTED" ? "GMAIL_NOT_CONFIGURED" : "GMAIL_NOT_CONFIGURED");
  });

  it("completes connect -> callback -> encrypted persistence -> status -> isolation -> disconnect", async () => {
    const alice = await registerUser("alice@example.com", "Alice");
    const bob = await registerUser("bob@example.com", "Bob");

    const connect = await request(app).get("/api/gmail/connect").set(alice.auth);
    expect(connect.status).toBe(200);
    const authUrl = new URL(connect.body.authorizationUrl as string);
    expect(authUrl.searchParams.get("scope")).toContain("gmail.send");
    const state = authUrl.searchParams.get("state")!;

    const badState = await request(app).get(
      "/api/gmail/callback?code=valid-oauth-code&state=forged-state",
    );
    expect(badState.status).toBe(302);
    expect(badState.headers.location).toContain("gmail=error");

    const cb = await request(app).get(
      `/api/gmail/callback?code=valid-oauth-code&state=${encodeURIComponent(state)}`,
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe("http://localhost:3000/settings?gmail=connected");

    const stored = stores.gmailConnections[0]!;
    expect(stored.accessTokenEncrypted).not.toContain("ya29.secret-access-token-value");
    expect(decryptSecret(stored.accessTokenEncrypted, GMAIL_CONFIG.encryptionKey)).toBe(
      "ya29.secret-access-token-value",
    );

    const connected = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(connected.body.connected).toBe(true);
    expect(connected.body.gmailEmail).toBe("alice.gmail@example.com");
    expect(connected.body).not.toHaveProperty("accessTokenEncrypted");

    const bobStatus = await request(app).get("/api/gmail/status").set(bob.auth);
    expect(bobStatus.body.connected).toBe(false);

    const disc = await request(app).delete("/api/gmail/disconnect").set(alice.auth);
    expect(disc.status).toBe(204);
    expect(revokedTokens).toEqual(["1//secret-refresh-token-value"]);
    expect(stores.gmailConnections).toHaveLength(0);
  });

  it("creates real Gmail drafts, sends with idempotency, refreshes expired tokens, and blocks disconnected users", async () => {
    const alice = await registerUser("alice@example.com", "Alice");
    const bob = await registerUser("bob@example.com", "Bob");

    // Disconnected user cannot send or create draft
    const notConn = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Hello",
      body: "Body text",
    });
    expect(notConn.status).toBe(409);
    expect(notConn.body.error.code).toBe("GMAIL_NOT_CONNECTED");

    // Connect Alice with an EXPIRED access token to test automatic refresh!
    expiresAtOnExchange = new Date(Date.now() - 10_000);
    await connectAliceGmail(alice.auth);

    // Create draft -> triggers refresh, persists encrypted refreshed token, calls Gmail API
    const draft = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Application — Frontend Engineer",
      body: "Plain text body",
    });
    expect(draft.status).toBe(201);
    expect(draft.body.draftId).toBe("draft-1");
    expect(refreshCount).toBe(1);
    expect(draftsCreated[0]!.accessToken).toBe("ya29.refreshed-access-token-1");
    expect(decryptSecret(stores.gmailConnections[0]!.accessTokenEncrypted, GMAIL_CONFIG.encryptionKey)).toBe(
      "ya29.refreshed-access-token-1",
    );
    // Google omits refresh_token on refresh responses; the existing encrypted refresh token MUST be preserved.
    expect(stores.gmailConnections[0]!.refreshTokenEncrypted).not.toBeNull();
    expect(decryptSecret(stores.gmailConnections[0]!.refreshTokenEncrypted!, GMAIL_CONFIG.encryptionKey)).toBe(
      "1//secret-refresh-token-value",
    );

    // Bob cannot send using Alice's connection
    const bobSend = await request(app).post("/api/gmail/send").set(bob.auth).send({
      to: "hr@company.example",
      subject: "Hijack",
      body: "No",
      idempotencyKey: "bob-key-12345678",
    });
    expect(bobSend.status).toBe(409);

    // Send email with idempotency key (twice -> sent ONLY ONCE!)
    const send1 = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Application — Frontend Engineer",
      body: "Plain text body",
      idempotencyKey: "idem-key-abc-12345",
    });
    expect(send1.status).toBe(200);
    expect(send1.body.messageId).toBe("msg-1");
    expect(messagesSent).toHaveLength(1);

    const send2 = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Application — Frontend Engineer",
      body: "Plain text body",
      idempotencyKey: "idem-key-abc-12345",
    });
    expect(send2.status).toBe(200);
    expect(send2.body.messageId).toBe("msg-1");
    expect(send2.body.deduplicated).toBe(true);
    expect(messagesSent).toHaveLength(1);

    // Revoked refresh token returns 401 GMAIL_RECONNECT_REQUIRED
    stores.gmailConnections[0]!.tokenExpiresAt = new Date(Date.now() - 10_000);
    failRefreshAsRevoked = true;
    const revoked = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Second email",
      body: "Body",
      idempotencyKey: "idem-key-revoked-99",
    });
    expect(revoked.status).toBe(401);
    expect(revoked.body.error.code).toBe("GMAIL_RECONNECT_REQUIRED");
  });

  it("strictly separates internships/experience from projects and isolates per-project URLs", () => {
    const parsed = parseResumeText(`
Aarav Patel
aarav.patel@example.com | +91 98765 43210 | Bengaluru, India

Summary
Full-stack engineer building TypeScript and PostgreSQL web applications.

Skills
TypeScript, React, Next.js, Node.js, PostgreSQL, Prisma, Docker

Internships
Software Engineering Intern | Cloud Labs | May 2023 - Aug 2023
- Built REST APIs and automated integration tests

Education
NIT Surathkal | B.Tech | Computer Science | 2020 - 2024 | CGPA: 8.9

Projects
ApplyFlow | Job application workspace
- Built with React, Node.js, PostgreSQL
https://github.com/aarav/applyflow
https://applyflow.example.com

BudgetBuddy | Personal finance tracker
- Built with TypeScript and Prisma
https://github.com/aarav/budgetbuddy
    `);

    expect(parsed.personal.fullName).toBe("Aarav Patel");
    expect(parsed.personal.email).toBe("aarav.patel@example.com");
    expect(parsed.experience).toHaveLength(1);
    expect(parsed.experience[0]!.designation).toContain("Intern");
    expect(parsed.experience[0]!.company).toContain("Cloud Labs");

    // Projects MUST NOT include internship; URLs MUST NOT leak across projects
    expect(parsed.projects).toHaveLength(2);
    expect(parsed.projects[0]!.name).toBe("ApplyFlow");
    expect(parsed.projects[0]!.githubUrl).toBe("https://github.com/aarav/applyflow");
    expect(parsed.projects[0]!.projectUrl).toBe("https://applyflow.example.com/");

    expect(parsed.projects[1]!.name).toBe("BudgetBuddy");
    expect(parsed.projects[1]!.githubUrl).toBe("https://github.com/aarav/budgetbuddy");
    expect(parsed.projects[1]!.projectUrl).toBeNull();
  });

  it("sanitizes Google avatar URLs and preserves avatar via cookie without DB storage", async () => {
    expect(sanitizeGoogleAvatarUrl("https://lh3.googleusercontent.com/a/valid")).toBe(
      "https://lh3.googleusercontent.com/a/valid",
    );
    expect(sanitizeGoogleAvatarUrl("http://lh3.googleusercontent.com/insecure")).toBeNull();
    expect(sanitizeGoogleAvatarUrl("https://evil.example.com/fake.png")).toBeNull();
    expect(sanitizeGoogleAvatarUrl("javascript:alert(1)")).toBeNull();

    const googleRes = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "valid-google-token" });
    expect(googleRes.status).toBe(200);
    expect(googleRes.body.user.avatarUrl).toBe("https://lh3.googleusercontent.com/a/test-photo");

    const cookies = (googleRes.headers["set-cookie"] as string[]) ?? [];
    expect(cookies.some((c) => c.startsWith("applyflow_avatar_url="))).toBe(true);
    const cookieHeader = cookies.map((c) => c.split(";")[0]).join("; ");

    const refreshed = await request(app).post("/api/auth/refresh").set("Cookie", cookieHeader);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.user.avatarUrl).toBe("https://lh3.googleusercontent.com/a/test-photo");
  });

  it("handles en-dash bullets, smashed 2-line headers, and embedded PDF link annotations per project", () => {
    const parsed = parseResumeText(
      `
Aman Example
Dehradun, India | +91-9000000000 | aman@example.com
EDUCATION
Bachelor of Technology in Computer Science and EngineeringAugust 2023 – July 2026
Example College of Engineering | Dehradun, IndiaCGPA: 7.2/10
PROFESSIONAL EXPERIENCE
Software Engineering InternJune 2023 – August 2023
VerveGen Tech Pvt LtdDehradun, India
–Developed 15+ reusable React.js components
–Optimized frontend load performance and initial render speed
TECHNICAL PROJECTS
Collabb - Real-Time Collaborative Code Editor | React.js, Node.js, Socket.io, RedisGitHub | Live
–Optimized React rendering, reducing component render time by 34%
AutoDesk - Support Ticket Management System | Node.js, Express.js, MongoDB, ReactGitHub | Live
–Implemented a MongoDB transactional outbox
TECHNICAL SKILLS
Infrastructure: Docker, Git, CI/CD, Vercel, Render
      `,
      [
        {
          lineText: "Collabb - Real-Time Collaborative Code Editor | React.js, Node.js",
          url: "https://github.com/example/collabb",
        },
        {
          lineText: "Collabb - Real-Time Collaborative Code Editor | React.js, Node.js",
          url: "https://collabb.example.com/",
        },
        {
          lineText: "AutoDesk - Support Ticket Management System | Node.js, Express.js",
          url: "https://github.com/example/autodesk",
        },
      ],
    );

    expect(parsed.personal.location).toBe("Dehradun, India");
    expect(parsed.education).toHaveLength(1);
    expect(parsed.education[0]!.institution).toBe("Example College of Engineering");
    expect(parsed.education[0]!.degree).toBe("Bachelor of Technology");
    expect(parsed.education[0]!.fieldOfStudy).toBe("Computer Science and Engineering");
    expect(parsed.education[0]!.description).toContain("CGPA: 7.2/10");

    expect(parsed.experience).toHaveLength(1);
    expect(parsed.experience[0]!.company).toBe("VerveGen Tech Pvt Ltd");
    expect(parsed.experience[0]!.designation).toBe("Software Engineering Intern");

    expect(parsed.projects).toHaveLength(2);
    expect(parsed.projects[0]!.name).toBe("Collabb");
    expect(parsed.projects[0]!.githubUrl).toBe("https://github.com/example/collabb");
    expect(parsed.projects[0]!.projectUrl).toBe("https://collabb.example.com/");
    expect(parsed.projects[0]!.technologies).not.toContain("Render");
    expect(parsed.projects[0]!.description).not.toMatch(/GitHub\s*Live/i);

    expect(parsed.projects[1]!.name).toBe("AutoDesk");
    expect(parsed.projects[1]!.githubUrl).toBe("https://github.com/example/autodesk");
    expect(parsed.projects[1]!.projectUrl).toBeNull();

    expect(parsed.skills).toContain("CI/CD");
    expect(parsed.skills).toContain("Render");
  });

  it("preserves existing encrypted refresh token when reconnecting without a new refresh_token", async () => {
    const alice = await registerUser("reconnect@example.com", "Alice");

    // 1. Initial connection includes offline refresh token
    await connectAliceGmail(alice.auth);
    const firstRefreshCipher = stores.gmailConnections[0]!.refreshTokenEncrypted!;
    expect(decryptSecret(firstRefreshCipher, GMAIL_CONFIG.encryptionKey)).toBe(
      "1//secret-refresh-token-value",
    );

    // 2. Reconnect when Google omits refresh_token (null and empty string)
    exchangeRefreshTokenToReturn = null;
    await connectAliceGmail(alice.auth);
    expect(stores.gmailConnections).toHaveLength(1);
    expect(stores.gmailConnections[0]!.refreshTokenEncrypted).toBe(firstRefreshCipher);

    exchangeRefreshTokenToReturn = "";
    await connectAliceGmail(alice.auth);

    expect(stores.gmailConnections).toHaveLength(1);
    expect(stores.gmailConnections[0]!.refreshTokenEncrypted).toBe(firstRefreshCipher);
    expect(
      decryptSecret(stores.gmailConnections[0]!.refreshTokenEncrypted!, GMAIL_CONFIG.encryptionKey),
    ).toBe("1//secret-refresh-token-value");
  });

  it("handles invalid_client, network ECONNRESET, and 429 on sendEmail cleanly without losing Gmail connection, and completes send after refresh", async () => {
    const alice = await registerUser("send-errors@example.com", "Alice");
    expiresAtOnExchange = new Date(Date.now() - 10_000);
    await connectAliceGmail(alice.auth);
    const initialRefreshCipher = stores.gmailConnections[0]!.refreshTokenEncrypted;

    // 1. invalid_client -> 502 GMAIL_CLIENT_CONFIG_ERROR, credentials remain intact
    refreshErrorToThrow = { response: { status: 401, data: { error: "invalid_client" } } };
    const invalidClientRes = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Client check",
      body: "Body",
      idempotencyKey: "send-invalid-client-1",
    });
    expect(invalidClientRes.status).toBe(502);
    expect(invalidClientRes.body.error.code).toBe("GMAIL_CLIENT_CONFIG_ERROR");
    expect(stores.gmailConnections[0]!.refreshTokenEncrypted).toBe(initialRefreshCipher);
    const statusAfterClientErr = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(statusAfterClientErr.body.connected).toBe(true);
    expect(statusAfterClientErr.body.needsReconnect).toBe(false);

    // 2. Network ECONNRESET & HTTP 429 -> 503 GMAIL_TEMPORARILY_UNAVAILABLE, connection preserved
    refreshErrorToThrow = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    const netErrRes = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Net check",
      body: "Body",
      idempotencyKey: "send-net-err-1",
    });
    expect(netErrRes.status).toBe(503);
    expect(netErrRes.body.error.code).toBe("GMAIL_TEMPORARILY_UNAVAILABLE");

    refreshErrorToThrow = { response: { status: 429 } };
    const rateLimitRes = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Rate limit check",
      body: "Body",
      idempotencyKey: "send-rate-limit-1",
    });
    expect(rateLimitRes.status).toBe(503);
    expect(rateLimitRes.body.error.code).toBe("GMAIL_TEMPORARILY_UNAVAILABLE");

    // 3. Recovery: refresh succeeds, updates tokenExpiresAt & accessTokenEncrypted, and sends email
    refreshErrorToThrow = null;
    const sendOk = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Recovered send",
      body: "Plain body",
      idempotencyKey: "send-recovered-1",
    });
    expect(sendOk.status).toBe(200);
    expect(sendOk.body.messageId).toBe("msg-1");
    expect(refreshCount).toBe(4);
    expect(messagesSent[0]!.accessToken).toBe("ya29.refreshed-access-token-4");
    expect(stores.gmailConnections[0]!.refreshTokenEncrypted).toBe(initialRefreshCipher);
    expect(stores.gmailConnections[0]!.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("keeps AI email generation independent from Gmail revocation or disconnection", async () => {
    const outApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: GMAIL_CONFIG,
      gmailOAuthAdapter: mockAdapter,
      tokenConfig: TOKEN_CONFIG,
      outreachLlmRunner: async () =>
        JSON.stringify({
          alternatives: [
            {
              style: "concise",
              label: "Concise & Direct",
              subject: "Application — Engineer at Acme",
              body: "Hi Acme team, I saw the Engineer opening and wanted to reach out directly. My recent work focuses on building full-stack and backend systems using TypeScript, Node.js, React, and PostgreSQL, with strong attention to API reliability and maintainability. Would you be open to a brief conversation this week? Best, Alice",
            },
            {
              style: "technical",
              label: "Technical & Project-Focused",
              subject: "Engineering background for Acme",
              body: "Hi team, I have been building production TypeScript APIs, authentication flows, and relational database systems with PostgreSQL and Prisma. I enjoy designing clean modular services backed by integration tests and clear contracts. I would be glad to walk through recent work anytime. Best, Alice",
            },
            {
              style: "startup",
              label: "Startup-Focused",
              subject: "Building for Acme (Engineer)",
              body: "Hi Acme team, I enjoy owning full-stack features end-to-end from schema design to frontend delivery and shipping reliable releases quickly using TypeScript and Node.js. If you are looking for an engineer who picks up ambiguous problems fast, I would love to connect. Best, Alice",
            },
          ],
        }),
    });

    const reg = await request(outApp).post("/api/auth/register").send({
      name: "Alice",
      email: "ai-gmail-indep@example.com",
      password: "StrongPassword123",
    });
    const aliceAuth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

    // Connect Alice with expired token and force invalid_grant on Gmail
    expiresAtOnExchange = new Date(Date.now() - 10_000);
    const connect = await request(outApp).get("/api/gmail/connect").set(aliceAuth);
    const state = new URL(connect.body.authorizationUrl as string).searchParams.get("state")!;
    await request(outApp).get(
      `/api/gmail/callback?code=valid-oauth-code&state=${encodeURIComponent(state)}`,
    );
    refreshErrorToThrow = { response: { status: 400, data: { error: "invalid_grant" } } };
    const draftFail = await request(outApp).post("/api/gmail/drafts").set(aliceAuth).send({
      to: "hr@acme.example",
      subject: "Test",
      body: "Body",
    });
    expect(draftFail.status).toBe(401);

    // Email generation must still succeed with 200 even while Gmail needsReconnect=true
    const genRes = await request(outApp).post("/api/outreach/generate").set(aliceAuth).send({
      channel: "email",
      purpose: "startup_cold_email",
      tone: "professional_direct",
      action: "generate",
      companyName: "Acme",
      roleTitle: "Engineer",
    });
    expect(genRes.status).toBe(200);
    expect(genRes.body.alternatives).toHaveLength(3);
  });

  it("classifies Google OAuth errors accurately and never disconnects on temporary network or 5xx errors", async () => {
    expect(
      classifyOAuthRefreshError({ response: { status: 400, data: { error: "invalid_grant" } } }).code,
    ).toBe("GMAIL_RECONNECT_REQUIRED");
    expect(
      classifyOAuthRefreshError({ response: { status: 401, data: { error: "invalid_client" } } }).code,
    ).toBe("GMAIL_CLIENT_CONFIG_ERROR");
    expect(
      classifyOAuthRefreshError({ response: { status: 403, data: { error: "insufficient_scope" } } }).code,
    ).toBe("GMAIL_MISSING_SCOPE");
    expect(classifyOAuthRefreshError(Object.assign(new Error("reset"), { code: "ECONNRESET" })).code).toBe(
      "GMAIL_TEMPORARILY_UNAVAILABLE",
    );
    expect(classifyOAuthRefreshError({ response: { status: 503 } }).code).toBe(
      "GMAIL_TEMPORARILY_UNAVAILABLE",
    );

    const alice = await registerUser("errors@example.com", "Alice");
    expiresAtOnExchange = new Date(Date.now() - 10_000);
    await connectAliceGmail(alice.auth);

    // 1. Temporary network / 503 error must return 503 and NOT set needsReconnect
    refreshErrorToThrow = { response: { status: 503, data: { error: "temporarily_unavailable" } } };
    const tempFail = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Test",
      body: "Body",
    });
    expect(tempFail.status).toBe(503);
    expect(tempFail.body.error.code).toBe("GMAIL_TEMPORARILY_UNAVAILABLE");

    const statusAfterTemp = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(statusAfterTemp.body.connected).toBe(true);
    expect(statusAfterTemp.body.needsReconnect).toBe(false);

    // 2. Definitive invalid_grant marks needsReconnect=true until user reconnects
    refreshErrorToThrow = { response: { status: 400, data: { error: "invalid_grant" } } };
    const revokedFail = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Test",
      body: "Body",
    });
    expect(revokedFail.status).toBe(401);
    expect(revokedFail.body.error.code).toBe("GMAIL_RECONNECT_REQUIRED");

    const statusAfterRevoke = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(statusAfterRevoke.body.connected).toBe(true);
    expect(statusAfterRevoke.body.needsReconnect).toBe(true);
    expect(statusAfterRevoke.body.reconnectReason).toContain("reconnect Gmail");

    // 3. Reconnecting clears needsReconnect and restores healthy state
    refreshErrorToThrow = null;
    expiresAtOnExchange = new Date(Date.now() + 3600_000);
    await connectAliceGmail(alice.auth);
    const statusAfterReconnect = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(statusAfterReconnect.body.connected).toBe(true);
    expect(statusAfterReconnect.body.needsReconnect).toBe(false);
  });

  it("detects insufficient Gmail scopes, coalesces concurrent refreshes, retries stale 401 access tokens, and disconnects cleanly", async () => {
    const alice = await registerUser("concurrent@example.com", "Alice");

    // 1. Insufficient scopes -> 403 GMAIL_MISSING_SCOPE and status reports needsReconnect=true
    exchangeScopeToReturn = "openid email";
    await connectAliceGmail(alice.auth);
    const badScopeRes = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@company.example",
      subject: "Scope check",
      body: "Body",
    });
    expect(badScopeRes.status).toBe(403);
    expect(badScopeRes.body.error.code).toBe("GMAIL_MISSING_SCOPE");

    const badScopeStatus = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(badScopeStatus.body.hasRequiredScopes).toBe(false);
    expect(badScopeStatus.body.needsReconnect).toBe(true);

    // 2. Reconnect with full scopes and expired access token -> 3 concurrent draft calls perform only 1 refresh
    exchangeScopeToReturn =
      "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send";
    expiresAtOnExchange = new Date(Date.now() - 10_000);
    await connectAliceGmail(alice.auth);
    refreshDelayMs = 40;

    const concurrent = await Promise.all([
      request(app).post("/api/gmail/drafts").set(alice.auth).send({
        to: "a@example.com",
        subject: "Draft 1",
        body: "Body 1",
      }),
      request(app).post("/api/gmail/drafts").set(alice.auth).send({
        to: "b@example.com",
        subject: "Draft 2",
        body: "Body 2",
      }),
      request(app).post("/api/gmail/drafts").set(alice.auth).send({
        to: "c@example.com",
        subject: "Draft 3",
        body: "Body 3",
      }),
    ]);
    for (const res of concurrent) {
      expect(res.status).toBe(201);
    }
    expect(refreshCount).toBe(1);
    expect(draftsCreated).toHaveLength(3);

    // 3. Stale 401 from Gmail API triggers one automatic refresh retry and succeeds
    refreshDelayMs = 0;
    draftErrorToThrowOnce = new AppError(
      401,
      "GMAIL_RECONNECT_REQUIRED",
      "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
    );
    const recoveredDraft = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "d@example.com",
      subject: "Recovered Draft",
      body: "Body",
    });
    expect(recoveredDraft.status).toBe(201);
    expect(refreshCount).toBe(2);
    expect(
      decryptSecret(stores.gmailConnections[0]!.accessTokenEncrypted, GMAIL_CONFIG.encryptionKey),
    ).toBe("ya29.refreshed-access-token-2");

    // 4. Disconnect explicitly clears credentials and state, then reconnect works cleanly
    const disc = await request(app).delete("/api/gmail/disconnect").set(alice.auth);
    expect(disc.status).toBe(204);
    expect(stores.gmailConnections).toHaveLength(0);
    const disconnectedStatus = await request(app).get("/api/gmail/status").set(alice.auth);
    expect(disconnectedStatus.body.connected).toBe(false);
    expect(disconnectedStatus.body.needsReconnect).toBe(false);
  });

  it("constructs RFC 2822 Base64URL MIME for multiple recipients, CC/BCC, and long Unicode subjects/bodies, and validates inputs", async () => {
    const unicodeSubject = "Application: Full-Stack Engineer — नमस्ते 🚀".repeat(2);
    const unicodeBody = "Hello team,\n\nI built Collabb — a real-time editor with Prisma & PostgreSQL ✨.\nBest,\nAman";

    const rawBase64Url = buildRawMimeMessage({
      from: "alice@example.com",
      to: "hr@example.com, lead@example.com",
      cc: ["cc1@example.com", "cc2@example.com"],
      bcc: ["bcc@example.com"],
      subject: unicodeSubject,
      textBody: unicodeBody,
    });

    // Strict Base64URL format (no +, /, or = padding)
    expect(rawBase64Url).not.toMatch(/[+/=]/);

    const normalizedB64 = rawBase64Url.replace(/-/g, "+").replace(/_/g, "/");
    const decodedMime = Buffer.from(normalizedB64, "base64").toString("utf8");
    const [rawHeaders, rawBody] = decodedMime.split("\r\n\r\n");

    expect(rawHeaders).toContain("From: alice@example.com");
    expect(rawHeaders).toContain("To: hr@example.com, lead@example.com");
    expect(rawHeaders).toContain("Cc: cc1@example.com, cc2@example.com");
    expect(rawHeaders).toContain("Bcc: bcc@example.com");
    expect(rawHeaders).toContain("MIME-Version: 1.0");
    expect(rawHeaders).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(rawHeaders).toContain("Content-Transfer-Encoding: base64");

    // Every RFC 2047 encoded-word stays <= 75 chars
    const encodedWords = rawHeaders!.match(/=\?UTF-8\?B\?[^?]+\?=/g) ?? [];
    expect(encodedWords.length).toBeGreaterThanOrEqual(2);
    for (const ew of encodedWords) {
      expect(ew.length).toBeLessThanOrEqual(75);
    }

    const decodedBody = Buffer.from(rawBody!.replace(/\r\n/g, ""), "base64").toString("utf8");
    expect(decodedBody).toContain("\r\n\r\n");
    expect(decodedBody.replace(/\r\n/g, "\n")).toBe(unicodeBody);

    // Route-level validation for invalid recipient, empty subject/body, and valid multi-recipient draft
    const alice = await registerUser("mime@example.com", "Alice");
    await connectAliceGmail(alice.auth);

    const invalidTo = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "not-an-email",
      subject: "Subject",
      body: "Body text",
    });
    expect(invalidTo.status).toBe(400);
    expect(invalidTo.body.error.code).toBe("VALIDATION_ERROR");

    const emptySubject = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "   ",
      body: "Body text",
    });
    expect(emptySubject.status).toBe(400);

    const emptyBody = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Valid Subject",
      body: "   ",
    });
    expect(emptyBody.status).toBe(400);

    const validMulti = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com, eng@example.com",
      cc: ["cc1@example.com"],
      bcc: ["bcc1@example.com"],
      subject: unicodeSubject,
      body: unicodeBody,
    });
    expect(validMulti.status).toBe(201);
    expect(validMulti.body.draftId).toBe("draft-1");
    expect(typeof validMulti.body.requestId).toBe("string");
  });

  it("classifies Gmail 400, 401, 403, 429, and 5xx errors with requestId correlation and prevents duplicate drafts after ambiguous timeouts", async () => {
    // Unit checks on parseGmailApiError
    expect(
      parseGmailApiError(
        400,
        JSON.stringify({ error: { code: 400, message: "Invalid To header", errors: [{ reason: "invalidArgument" }] } }),
      ),
    ).toMatchObject({ statusCode: 400, code: "GMAIL_INVALID_RECIPIENT" });

    expect(
      parseGmailApiError(
        400,
        JSON.stringify({ error: { code: 400, message: "Invalid raw message", errors: [{ reason: "invalidArgument" }] } }),
      ),
    ).toMatchObject({ statusCode: 400, code: "GMAIL_BAD_REQUEST" });

    expect(
      parseGmailApiError(
        400,
        JSON.stringify({ error: { code: 400, message: "Mail service not enabled", errors: [{ reason: "failedPrecondition" }] } }),
      ),
    ).toMatchObject({ statusCode: 400, code: "GMAIL_ACCOUNT_UNSUPPORTED" });

    expect(
      parseGmailApiError(
        403,
        JSON.stringify({ error: { status: "PERMISSION_DENIED", details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } }),
      ),
    ).toMatchObject({ statusCode: 403, code: "GMAIL_MISSING_SCOPE" });

    expect(
      parseGmailApiError(
        403,
        JSON.stringify({ error: { message: "Gmail API has not been used", errors: [{ reason: "accessNotConfigured" }] } }),
      ),
    ).toMatchObject({ statusCode: 503, code: "GMAIL_API_DISABLED" });

    expect(
      parseGmailApiError(
        403,
        JSON.stringify({ error: { errors: [{ reason: "rateLimitExceeded" }] } }),
      ),
    ).toMatchObject({ statusCode: 429, code: "GMAIL_RATE_LIMITED" });

    expect(parseGmailApiError(429, "{}")).toMatchObject({
      statusCode: 429,
      code: "GMAIL_RATE_LIMITED",
    });

    expect(parseGmailApiError(503, "{}")).toMatchObject({
      statusCode: 503,
      code: "GMAIL_TEMPORARILY_UNAVAILABLE",
    });

    // Integration flow against POST /api/gmail/drafts
    const alice = await registerUser("draft-errors@example.com", "Alice");
    await connectAliceGmail(alice.auth);

    // 1. 400 invalid argument returns 400 (NOT 502) + requestId + does NOT mark needsReconnect
    draftErrorToThrowOnce = parseGmailApiError(
      400,
      JSON.stringify({ error: { message: "Bad header", errors: [{ reason: "invalidArgument" }] } }),
    );
    const badReq = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Draft Test",
      body: "Body text",
    });
    expect(badReq.status).toBe(400);
    expect(badReq.body.error.code).toBe("GMAIL_BAD_REQUEST");
    expect(typeof badReq.body.error.requestId).toBe("string");

    // 2. 429 rate limit returns 429 + preserves connected status
    draftErrorToThrowOnce = parseGmailApiError(429, "{}");
    const rateRes = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Draft Test",
      body: "Body text",
    });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error.code).toBe("GMAIL_RATE_LIMITED");
    expect((await request(app).get("/api/gmail/status").set(alice.auth)).body.needsReconnect).toBe(false);

    // 3. Network timeout (ambiguous outcome where Gmail actually created draft-upstream-timeout)
    //    Retrying with the same idempotencyKey recovers existing draft instead of creating a duplicate.
    const timeoutErr = Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
    draftErrorToThrowOnce = timeoutErr;
    listRecentDraftsResult = [{ draftId: "draft-upstream-timeout", subject: "Ambiguous Timeout Subject" }];

    const timedOutRes = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Ambiguous Timeout Subject",
      body: "Body text for timeout test",
      idempotencyKey: "draft-idem-timeout-001",
    });
    expect(timedOutRes.status).toBe(503);
    expect(timedOutRes.body.error.code).toBe("GMAIL_TEMPORARILY_UNAVAILABLE");
    expect(typeof timedOutRes.body.error.requestId).toBe("string");
    expect(draftsCreated).toHaveLength(0);

    const retryRes = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Ambiguous Timeout Subject",
      body: "Body text for timeout test",
      idempotencyKey: "draft-idem-timeout-001",
    });
    expect(retryRes.status).toBe(201);
    expect(retryRes.body.draftId).toBe("draft-upstream-timeout");
    expect(retryRes.body.deduplicated).toBe(true);
    expect(draftsCreated).toHaveLength(0);

    // 4. Subsequent retry after confirmed log also returns deduplicated draft without hitting createDraft
    const thirdRes = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "hr@example.com",
      subject: "Ambiguous Timeout Subject",
      body: "Body text for timeout test",
      idempotencyKey: "draft-idem-timeout-001",
    });
    expect(thirdRes.status).toBe(201);
    expect(thirdRes.body.draftId).toBe("draft-upstream-timeout");
    expect(thirdRes.body.deduplicated).toBe(true);
    expect(draftsCreated).toHaveLength(0);
  });
});
