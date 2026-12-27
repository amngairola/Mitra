import { Prisma } from "@applyflow/database";
import { OAuth2Client } from "google-auth-library";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { validateOAuthEnv } from "../src/config/env.js";
import {
  createDefaultGmailOAuthAdapter,
  type GmailOAuthAdapter,
  type GmailOAuthConfig,
} from "../src/modules/gmail/gmail.service.js";
import { AppError } from "../src/utils/appError.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import type { GoogleTokenVerifier } from "../src/utils/googleAuth.js";
import { parseResumeText } from "../src/utils/resumeParser.js";
import { buildSampleResumePdf } from "./pdfFixture.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "stabilization-access-secret-minimum-32-chars",
  refreshSecret: "stabilization-refresh-secret-minimum-32-chars",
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

describe("ApplyFlow Stabilization Suite", () => {
  let stores: ReturnType<typeof createInMemoryStores>;
  let app: ReturnType<typeof createApp>;

  const googleVerifier: GoogleTokenVerifier = async (idToken) => {
    if (idToken === "valid-new-google") {
      return {
        googleId: "sub-new-user-1",
        email: "new.google@example.com",
        name: "New Google User",
        emailVerified: true,
        avatarUrl: "https://lh3.googleusercontent.com/a/photo-1",
      };
    }
    if (idToken === "valid-existing-password-email") {
      return {
        googleId: "sub-collision-1",
        email: "password.user@example.com",
        name: "Password User",
        emailVerified: true,
      };
    }
    throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  };

  const gmailAdapter: GmailOAuthAdapter = {
    buildAuthorizationUrl(state) {
      const qs = new URLSearchParams({
        client_id: GMAIL_CONFIG.clientId,
        redirect_uri: GMAIL_CONFIG.redirectUri,
        response_type: "code",
        scope:
          "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send",
        state,
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`;
    },
    async exchangeCode() {
      return {
        gmailEmail: "connected@example.com",
        accessToken: "ya29.access",
        refreshToken: "1//refresh",
        scope:
          "openid email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send",
        expiresAt: new Date(Date.now() + 3600_000),
      };
    },
    async refreshAccessToken() {
      return {
        accessToken: "ya29.refreshed",
        refreshToken: null,
        expiresAt: new Date(Date.now() + 3600_000),
      };
    },
    async createDraft() {
      return { draftId: "draft-123" };
    },
    async sendMessage() {
      return { messageId: "msg-123", threadId: "thr-123" };
    },
    async revokeToken() {},
  };

  beforeEach(() => {
    stores = createInMemoryStores();
    app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: GMAIL_CONFIG,
      gmailOAuthAdapter: gmailAdapter,
      googleTokenVerifier: googleVerifier,
      tokenConfig: TOKEN_CONFIG,
    });
  });

  describe("1. Email/password login errors & safe backend failures", () => {
    it("returns 400 validation errors with field details for invalid email format or missing fields", async () => {
      const badEmail = await request(app).post("/api/auth/login").send({
        email: "not-an-email",
        password: "Password123",
      });
      expect(badEmail.status).toBe(400);
      expect(badEmail.body.error.code).toBe("VALIDATION_ERROR");
      expect(badEmail.body.error.details).toEqual([
        { field: "email", message: "Enter a valid email address" },
      ]);

      const missingPassword = await request(app).post("/api/auth/login").send({
        email: "user@example.com",
        password: "",
      });
      expect(missingPassword.status).toBe(400);
      expect(missingPassword.body.error.code).toBe("VALIDATION_ERROR");
      expect(missingPassword.body.error.details[0]?.field).toBe("password");
    });

    it("returns identical 401 'Invalid email or password.' for nonexistent email and wrong password", async () => {
      await request(app).post("/api/auth/register").send({
        name: "Test User",
        email: "user@example.com",
        password: "StrongPassword123",
      });

      const nonexistent = await request(app).post("/api/auth/login").send({
        email: "nobody@example.com",
        password: "StrongPassword123",
      });
      const wrongPassword = await request(app).post("/api/auth/login").send({
        email: "user@example.com",
        password: "WrongPassword123",
      });

      expect(nonexistent.status).toBe(401);
      expect(wrongPassword.status).toBe(401);
      expect(nonexistent.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(nonexistent.body.error.message).toBe("Invalid email or password.");
      expect(wrongPassword.body.error.message).toBe("Invalid email or password.");
    });

    it("never exposes Prisma/SQL/stack traces when database is unavailable or throws unexpectedly", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const dbDownApp = createApp({
          authRepository: {
            ...stores.authRepository,
            async findUserByEmail() {
              throw new Prisma.PrismaClientInitializationError(
                "Can't reach database server at `db.secret-host.internal:5432`",
                "6.19.3",
              );
            },
          },
          tokenConfig: TOKEN_CONFIG,
        });

        const dbDownRes = await request(dbDownApp).post("/api/auth/login").send({
          email: "user@example.com",
          password: "StrongPassword123",
        });
        expect(dbDownRes.status).toBe(503);
        expect(dbDownRes.body.error.code).toBe("SERVICE_UNAVAILABLE");
        expect(JSON.stringify(dbDownRes.body)).not.toContain("Prisma");
        expect(JSON.stringify(dbDownRes.body)).not.toContain("secret-host");

        const crashApp = createApp({
          authRepository: {
            ...stores.authRepository,
            async findUserByEmail() {
              throw new Error("SELECT * FROM users WHERE secret_internal_sql_error");
            },
          },
          tokenConfig: TOKEN_CONFIG,
        });

        const crashRes = await request(crashApp).post("/api/auth/login").send({
          email: "user@example.com",
          password: "StrongPassword123",
        });
        expect(crashRes.status).toBe(500);
        expect(crashRes.body.error.code).toBe("INTERNAL_SERVER_ERROR");
        expect(JSON.stringify(crashRes.body)).not.toContain("SELECT");
        expect(JSON.stringify(crashRes.body)).not.toContain("secret_internal_sql_error");
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });

    it("clears stale refresh cookie when refresh fails with 401", async () => {
      const res = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", "applyflow_refresh_token=forged.token.value");
      expect(res.status).toBe(401);
      const setCookie = String(res.headers["set-cookie"] ?? "");
      expect(setCookie).toContain("applyflow_refresh_token=;");
      expect(setCookie).toContain("Expires=");
    });
  });

  describe("2. Google Sign-In timing logs, single lookup, and conflict protection", () => {
    it("logs step timing without exposing tokens, emails, or credentials", async () => {
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      try {
        const first = await request(app)
          .post("/api/auth/google")
          .send({ idToken: "valid-new-google" });
        expect(first.status).toBe(200);
        expect(first.body.user.email).toBe("new.google@example.com");

        const second = await request(app)
          .post("/api/auth/google")
          .send({ idToken: "valid-new-google" });
        expect(second.status).toBe(200);
        expect(second.body.user.id).toBe(first.body.user.id);

        const timingLogs = infoSpy.mock.calls
          .map((call) => String(call[0]))
          .filter((msg) => msg.includes("[auth.google] timing"));
        expect(timingLogs).toHaveLength(2);
        expect(timingLogs[0]).toContain("outcome=created");
        expect(timingLogs[1]).toContain("outcome=existing");
        for (const log of timingLogs) {
          expect(log).toMatch(/verifyMs=\d+/);
          expect(log).toMatch(/lookupMs=\d+/);
          expect(log).toMatch(/sessionMs=\d+/);
          expect(log).toMatch(/totalMs=\d+/);
          expect(log).not.toContain("valid-new-google");
          expect(log).not.toContain("new.google@example.com");
          expect(log).not.toContain("sub-new-user-1");
        }
      } finally {
        infoSpy.mockRestore();
      }
    });

    it("rejects failed Google token verification and preserves password-account conflict protection", async () => {
      const badToken = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "forged-google-token" });
      expect(badToken.status).toBe(401);
      expect(badToken.body.error.code).toBe("INVALID_GOOGLE_TOKEN");

      await request(app).post("/api/auth/register").send({
        name: "Password User",
        email: "password.user@example.com",
        password: "StrongPassword123",
      });

      const conflict = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "valid-existing-password-email" });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe("ACCOUNT_EXISTS_WITH_PASSWORD");
    });
  });

  describe("3. Gmail OAuth redirect_uri consistency, startup validation, and logs", () => {
    it("generates authorization URL and exchanges token using exact GMAIL_OAUTH_REDIRECT_URI with safe diagnostic logs", async () => {
      const adapter = createDefaultGmailOAuthAdapter(GMAIL_CONFIG);
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const getTokenSpy = vi
        .spyOn(OAuth2Client.prototype, "getToken")
        .mockResolvedValue({
          tokens: {
            access_token: "ya29.mock-access",
            refresh_token: "1//mock-refresh",
            scope: "openid email https://www.googleapis.com/auth/gmail.send",
            expiry_date: Date.now() + 3600_000,
          },
          res: null,
        } as never);
      const verifyIdTokenSpy = vi
        .spyOn(OAuth2Client.prototype, "request")
        .mockResolvedValue({ data: { email: "real-test@example.com" } } as never);

      try {
        const authUrl = new URL(adapter.buildAuthorizationUrl("state-123"));
        expect(authUrl.origin).toBe("https://accounts.google.com");
        const authRedirectUri = authUrl.searchParams.get("redirect_uri");
        expect(authRedirectUri).toBe("http://localhost:4000/api/gmail/callback");
        expect(authUrl.searchParams.get("client_id")).toBe(GMAIL_CONFIG.clientId);
        expect(authUrl.searchParams.get("scope")).toContain(
          "https://www.googleapis.com/auth/gmail.send",
        );

        const exchanged = await adapter.exchangeCode("auth-code-abc");
        expect(exchanged.gmailEmail).toBe("real-test@example.com");
        expect(getTokenSpy).toHaveBeenCalledWith({
          code: "auth-code-abc",
          redirect_uri: authRedirectUri,
        });

        const logs = infoSpy.mock.calls.map((c) => String(c[0]));
        const authorizeLog = logs.find((l) => l.includes("[gmail.oauth] authorize"));
        const exchangeLog = logs.find((l) => l.includes("[gmail.oauth] token_exchange"));
        expect(authorizeLog).toContain("sentRedirectUri=http://localhost:4000/api/gmail/callback");
        expect(exchangeLog).toContain("sentRedirectUri=http://localhost:4000/api/gmail/callback");
        for (const log of [authorizeLog ?? "", exchangeLog ?? ""]) {
          expect(log).not.toContain("test-client-secret");
          expect(log).not.toContain("auth-code-abc");
          expect(log).not.toContain("ya29.mock-access");
          expect(log).not.toContain("1//mock-refresh");
        }
      } finally {
        infoSpy.mockRestore();
        getTokenSpy.mockRestore();
        verifyIdTokenSpy.mockRestore();
      }
    });

    it("exposes safe non-secret Gmail redirect URI diagnostics on GET /api/gmail/status", async () => {
      const reg = await request(app).post("/api/auth/register").send({
        name: "Diag User",
        email: "diag@example.com",
        password: "StrongPassword123",
      });
      const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

      const statusRes = await request(app).get("/api/gmail/status").set(auth);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.redirectUri).toBe("http://localhost:4000/api/gmail/callback");
      expect(statusRes.body.redirectUriValid).toBe(true);
      expect(statusRes.body.configErrors).toEqual([]);
      expect(JSON.stringify(statusRes.body)).not.toContain("test-client-secret");
      expect(JSON.stringify(statusRes.body)).not.toContain("encryption-key");
    });

    it("detects mixed-up NextAuth callback URLs and missing production OAuth config", () => {
      const mixedUp = validateOAuthEnv({
        nodeEnv: "development",
        googleClientId: "cid",
        googleClientSecret: "csec",
        gmailRedirectUri: "http://localhost:3000/api/auth/callback/google",
        gmailEncryptionKey: "key",
        frontendUrl: "http://localhost:3000",
      });
      expect(mixedUp.valid).toBe(false);
      expect(mixedUp.errors[0]).toContain("/api/gmail/callback");

      const prodLocalhost = validateOAuthEnv({
        nodeEnv: "production",
        googleClientId: "cid",
        googleClientSecret: "csec",
        gmailRedirectUri: "http://localhost:4000/api/gmail/callback",
        gmailEncryptionKey: "key",
        frontendUrl: "https://app.example.com",
      });
      expect(prodLocalhost.valid).toBe(false);
      expect(prodLocalhost.errors.join(" ")).toContain("https://");
      expect(prodLocalhost.errors.join(" ")).toContain("localhost");

      const validProd = validateOAuthEnv({
        nodeEnv: "production",
        googleClientId: "cid",
        googleClientSecret: "csec",
        gmailRedirectUri: "https://api.example.com/api/gmail/callback",
        gmailEncryptionKey: "key",
        frontendUrl: "https://app.example.com",
      });
      expect(validProd.valid).toBe(true);
      expect(validProd.errors).toHaveLength(0);
    });

    it("returns persisted Gmail draft/send logs from GET /api/gmail/logs", async () => {
      const reg = await request(app).post("/api/auth/register").send({
        name: "Gmail Logger",
        email: "logger@example.com",
        password: "StrongPassword123",
      });
      const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

      const emptyLogs = await request(app).get("/api/gmail/logs").set(auth);
      expect(emptyLogs.status).toBe(200);
      expect(emptyLogs.body.logs).toEqual([]);

      const connect = await request(app).get("/api/gmail/connect").set(auth);
      const state = new URL(connect.body.authorizationUrl as string).searchParams.get("state")!;
      await request(app).get(
        `/api/gmail/callback?code=valid&state=${encodeURIComponent(state)}`,
      );

      await request(app).post("/api/gmail/drafts").set(auth).send({
        to: "recruiter@company.com",
        subject: "Application — SWE",
        body: "Hello",
      });
      await request(app).post("/api/gmail/send").set(auth).send({
        to: "hr@company.com",
        subject: "Follow-up",
        body: "Thanks!",
        idempotencyKey: "logs-test-key-1",
      });

      const logsRes = await request(app).get("/api/gmail/logs").set(auth);
      expect(logsRes.status).toBe(200);
      expect(logsRes.body.logs).toHaveLength(2);
      expect(logsRes.body.logs.map((l: { action: string }) => l.action).sort()).toEqual([
        "DRAFT",
        "SENT",
      ]);
    });
  });

  describe("5. Resume parser strict Projects vs Work Experience separation & deduplication", () => {
    it("keeps Collabb, AutoDesk, and Tracker.io under Projects and VerveGen Tech Pvt Ltd under Work Experience", () => {
      const parsed = parseResumeText(
        `
Aman Sharma
aman@example.com | Dehradun, India

WORK EXPERIENCE & INTERNSHIPS
Software Engineering Intern — VerveGen Tech Pvt Ltd
June 2023 – August 2023
• Built responsive React components and collaborated with backend engineers
• Improved UI performance and fixed cross-browser layout issues

PROJECTS
Collabb
Real-Time Collaborative Code Editor
React.js, Node.js, Socket.IO, Redis, GenAI
GitHub | Live Demo
• Built real-time collaborative editing with conflict-free synchronization

AutoDesk
Support Ticket Management System
Node.js, Express.js, MongoDB, React
GitHub | Live Demo
• Designed role-based ticket workflows and automated status updates

Tracker.io
Gamified DSA Progress Tracker
MERN Stack, OAuth 2.0, JWT
GitHub | Live Demo
• Implemented OAuth 2.0 login and streak tracking for DSA problems
        `,
        [
          { lineText: "GitHub | Live Demo", url: "https://github.com/aman/collabb" },
          { lineText: "GitHub | Live Demo", url: "https://collabb.example.com/" },
        ],
      );

      expect(parsed.experience).toHaveLength(1);
      expect(parsed.experience[0]!.designation).toBe("Software Engineering Intern");
      expect(parsed.experience[0]!.company).toBe("VerveGen Tech Pvt Ltd");
      expect(parsed.experience[0]!.startDate?.toISOString().slice(0, 7)).toBe("2023-06");
      expect(parsed.experience[0]!.endDate?.toISOString().slice(0, 7)).toBe("2023-08");
      expect(parsed.experience[0]!.description).toContain("Built responsive React components");
      expect(parsed.experience[0]!.description).not.toContain("Collabb");
      expect(parsed.experience[0]!.description).not.toContain("AutoDesk");
      expect(parsed.experience[0]!.description).not.toContain("Tracker.io");

      expect(parsed.projects.map((p) => p.name)).toEqual(["Collabb", "AutoDesk", "Tracker.io"]);
      expect(parsed.projects[0]!.technologies).toContain("GenAI");
      expect(parsed.projects[1]!.technologies).toContain("MongoDB");
      expect(parsed.projects[2]!.technologies).toContain("OAuth 2.0");
      expect(parsed.projects[2]!.technologies).toContain("JWT");
    });

    it("never turns project-like lines inside an experience section into fake employment", () => {
      const parsed = parseResumeText(`
EXPERIENCE
Collabb
https://github.com/aman/collabb
GitHub | Live Demo
      `);
      expect(parsed.experience).toHaveLength(0);
    });

    it("prevents duplicate projects and experiences when uploading the same resume twice", async () => {
      const reg = await request(app).post("/api/auth/register").send({
        name: "Resume User",
        email: "resume.dedup@example.com",
        password: "StrongPassword123",
      });
      const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

      const pdfBuffer = buildSampleResumePdf([
        "Aman Sharma",
        "WORK EXPERIENCE",
        "Software Engineering Intern | VerveGen Tech Pvt Ltd | June 2023 - August 2023",
        "- Built reusable UI modules",
        "PROJECTS",
        "Collabb - Real-Time Collaborative Code Editor | React.js, Node.js, Redis https://github.com/aman/collabb",
        "AutoDesk - Support Ticket Management System | Node.js, MongoDB https://github.com/aman/autodesk",
        "Tracker.io - Gamified DSA Progress Tracker | OAuth 2.0, JWT https://github.com/aman/tracker",
      ]);

      const upload1 = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", pdfBuffer, { filename: "resume1.pdf", contentType: "application/pdf" });
      expect(upload1.status).toBe(201);

      const upload2 = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", pdfBuffer, { filename: "resume2.pdf", contentType: "application/pdf" });
      expect(upload2.status).toBe(201);

      const profile = await request(app).get("/api/profile").set(auth);
      expect(profile.status).toBe(200);
      expect(profile.body.experience).toHaveLength(1);
      expect(profile.body.projects).toHaveLength(3);
      expect(profile.body.projects.map((p: { name: string }) => p.name)).toEqual([
        "Collabb",
        "AutoDesk",
        "Tracker.io",
      ]);
    });
  });
});
