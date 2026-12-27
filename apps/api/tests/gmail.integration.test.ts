import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { GmailOAuthAdapter, GmailOAuthConfig } from "../src/modules/gmail/gmail.service.js";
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
  let app: ReturnType<typeof createApp>;

  const mockAdapter: GmailOAuthAdapter = {
    buildAuthorizationUrl(state) {
      const qs = new URLSearchParams({
        client_id: GMAIL_CONFIG.clientId,
        redirect_uri: GMAIL_CONFIG.redirectUri,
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
        refreshToken: "1//secret-refresh-token-value",
        scope:
          "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send",
        expiresAt: expiresAtOnExchange,
      };
    },
    async refreshAccessToken() {
      refreshCount += 1;
      if (failRefreshAsRevoked) {
        throw new AppError(
          401,
          "GMAIL_RECONNECT_REQUIRED",
          "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings.",
        );
      }
      return {
        accessToken: "ya29.refreshed-access-token",
        refreshToken: null,
        expiresAt: new Date(Date.now() + 3600_000),
      };
    },
    async createDraft(accessToken, raw) {
      draftsCreated.push({ accessToken, raw });
      return { draftId: `draft-${draftsCreated.length}` };
    },
    async sendMessage(accessToken, raw) {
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
    expect(draftsCreated[0]!.accessToken).toBe("ya29.refreshed-access-token");
    expect(decryptSecret(stores.gmailConnections[0]!.accessTokenEncrypted, GMAIL_CONFIG.encryptionKey)).toBe(
      "ya29.refreshed-access-token",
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
});
