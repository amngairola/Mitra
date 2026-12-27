import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { GmailOAuthAdapter, GmailOAuthConfig } from "../src/modules/gmail/gmail.service.js";
import {
  LINKEDIN_OUTREACH_EXAMPLES,
  REFERRAL_EMAIL_EXAMPLES,
} from "../src/modules/outreach/outreach.prompts.js";
import { createDefaultGeminiOutreachRunner } from "../src/modules/outreach/outreach.service.js";
import { validateOutreachAlternatives } from "../src/modules/outreach/outreach.validator.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { localDiskResumeStorage } from "../src/utils/fileStorage.js";
import {
  clearPendingResumeDeletionsForTests,
  getPendingResumeDeletions,
  retryPendingResumeDeletions,
} from "../src/utils/resumeCleanup.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";
import { buildSampleResumePdf } from "./pdfFixture.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "privacy-test-access-secret-minimum-32-chars",
  refreshSecret: "privacy-test-refresh-secret-minimum-32-chars",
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

describe("Privacy, Resume Replacement Lifecycle & AI Referral Outreach", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
    clearPendingResumeDeletionsForTests();
  });

  async function registerAndAuth(app: ReturnType<typeof createApp>, email: string, name: string) {
    const res = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    return {
      userId: res.body.user.id as string,
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  describe("1. Privacy & safe OAuth errors", () => {
    it("hides env var names when Gmail is unconfigured and strips raw callback errors", async () => {
      const adapter: GmailOAuthAdapter = {
        buildAuthorizationUrl: (state) =>
          `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(GMAIL_CONFIG.redirectUri)}&state=${state}`,
        async exchangeCode() {
          throw new Error("gaxios internal token endpoint detail secret_value_123");
        },
        async refreshAccessToken() {
          throw new Error("not used");
        },
        async createDraft() {
          throw new Error("not used");
        },
        async sendMessage() {
          throw new Error("not used");
        },
        async revokeToken() {},
      };

      const unconfApp = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        gmailOAuthConfig: { ...GMAIL_CONFIG, clientSecret: "" },
        gmailOAuthAdapter: adapter,
        tokenConfig: TOKEN_CONFIG,
      });

      const user = await registerAndAuth(unconfApp, "priv@example.com", "Priv User");
      const connectUnconf = await request(unconfApp).get("/api/gmail/connect").set(user.auth);
      expect(connectUnconf.status).toBe(503);
      expect(connectUnconf.body.error.message).not.toContain("GOOGLE_CLIENT_SECRET");
      expect(connectUnconf.body.error.message).not.toContain("GMAIL_OAUTH_REDIRECT_URI");

      const confApp = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        gmailOAuthConfig: GMAIL_CONFIG,
        gmailOAuthAdapter: adapter,
        tokenConfig: TOKEN_CONFIG,
      });

      const user2 = await registerAndAuth(confApp, "cb@example.com", "CB User");
      const connect = await request(confApp).get("/api/gmail/connect").set(user2.auth);
      const state = new URL(connect.body.authorizationUrl as string).searchParams.get("state")!;
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      try {
        const cbRes = await request(confApp).get(
          `/api/gmail/callback?code=super-secret-code&state=${encodeURIComponent(state)}`,
        );
        expect(cbRes.status).toBe(302);
        expect(cbRes.headers.location).toContain("gmail=error");
        expect(cbRes.headers.location).not.toContain("secret_value_123");
        expect(cbRes.headers.location).not.toContain("gaxios");

        const logs = infoSpy.mock.calls.map((c) => String(c[0]));
        const cbLog = logs.find((l) => l.includes("[gmail.oauth] callback_status="));
        expect(cbLog).toBeDefined();
        expect(cbLog).not.toContain("super-secret-code");
        expect(cbLog).not.toContain(state);
      } finally {
        infoSpy.mockRestore();
      }
    });
  });

  describe("2. Resume replacement lifecycle", () => {
    it("replaces active resume, deletes old file and row, preserves media and other users, and handles failures", async () => {
      const files = new Map<string, Buffer>();
      const deleted: Array<{ fileUrl: string; ownerUserId?: string }> = [];
      let failDeleteUrls = new Set<string>();
      let seq = 0;

      const storage = {
        async savePdf(userId: string, buffer: Buffer) {
          seq += 1;
          const url = `/uploads/resumes/${userId}-v${seq}.pdf`;
          files.set(url, buffer);
          return url;
        },
        async deleteFile(fileUrl: string, ownerUserId?: string) {
          deleted.push({ fileUrl, ownerUserId });
          if (failDeleteUrls.has(fileUrl)) {
            throw new Error("Simulated storage delete failure");
          }
          if (ownerUserId && !path.basename(fileUrl).startsWith(`${ownerUserId}-`)) {
            return;
          }
          files.delete(fileUrl);
        },
      };

      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        resumeStorage: storage,
        tokenConfig: TOKEN_CONFIG,
      });

      const alice = await registerAndAuth(app, "alice-res@example.com", "Alice");
      const bob = await registerAndAuth(app, "bob-res@example.com", "Bob");

      // Alice adds unrelated media
      await request(app).post("/api/profile/media").set(alice.auth).send({
        type: "INTRO_VIDEO",
        title: "Intro",
        mediaUrl: "https://example.com/intro",
      });

      const pdf1 = buildSampleResumePdf(["Alice", "Skills", "React, TypeScript"]);
      const pdf2 = buildSampleResumePdf(["Alice", "Skills", "React, Node.js, PostgreSQL"]);
      const bobPdf = buildSampleResumePdf(["Bob", "Skills", "Python"]);

      const up1 = await request(app)
        .post("/api/profile/resume")
        .set(alice.auth)
        .attach("resume", pdf1, { filename: "v1.pdf", contentType: "application/pdf" });
      expect(up1.status).toBe(201);
      const url1 = up1.body.resume.fileUrl as string;
      expect(files.has(url1)).toBe(true);

      const bobUp = await request(app)
        .post("/api/profile/resume")
        .set(bob.auth)
        .attach("resume", bobPdf, { filename: "bob.pdf", contentType: "application/pdf" });
      expect(bobUp.status).toBe(201);
      const bobUrl = bobUp.body.resume.fileUrl as string;

      // Invalid PDF preserves Alice's first resume
      const badUp = await request(app)
        .post("/api/profile/resume")
        .set(alice.auth)
        .attach("resume", Buffer.from("not-a-pdf"), {
          filename: "bad.pdf",
          contentType: "application/pdf",
        });
      expect(badUp.status).toBe(400);
      expect(files.has(url1)).toBe(true);
      expect((await stores.profileRepository.listResumes!(alice.userId))).toHaveLength(1);

      // Valid replacement deletes old file and keeps Bob + Alice media untouched
      const up2 = await request(app)
        .post("/api/profile/resume")
        .set(alice.auth)
        .attach("resume", pdf2, { filename: "v2.pdf", contentType: "application/pdf" });
      expect(up2.status).toBe(201);
      const url2 = up2.body.resume.fileUrl as string;
      expect(url2).not.toBe(url1);
      expect(files.has(url1)).toBe(false);
      expect(files.has(url2)).toBe(true);
      expect(files.has(bobUrl)).toBe(true);
      expect(deleted.some((d) => d.fileUrl === url1 && d.ownerUserId === alice.userId)).toBe(true);

      const aliceProfile = await request(app).get("/api/profile").set(alice.auth);
      expect(aliceProfile.body.resume.fileUrl).toBe(url2);
      expect(aliceProfile.body.media).toHaveLength(1);
      expect((await stores.profileRepository.listResumes!(alice.userId))).toHaveLength(1);

      // Storage deletion failure queues retryable cleanup without failing upload
      failDeleteUrls = new Set([url2]);
      const up3 = await request(app)
        .post("/api/profile/resume")
        .set(alice.auth)
        .attach("resume", pdf1, { filename: "v3.pdf", contentType: "application/pdf" });
      expect(up3.status).toBe(201);
      expect(getPendingResumeDeletions(alice.userId).map((d) => d.fileUrl)).toContain(url2);
      expect(files.has(url2)).toBe(true);

      // Clearing failure allows retryable cleanup to delete orphaned old file
      failDeleteUrls.clear();
      const retryResult = await retryPendingResumeDeletions(storage, alice.userId);
      expect(retryResult).toEqual({ retried: 1, succeeded: 1, failed: 0 });
      expect(files.has(url2)).toBe(false);
      expect(getPendingResumeDeletions(alice.userId)).toHaveLength(0);
    });

    it("refuses local disk deletion across user ownership boundaries", async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "applyflow-res-own-"));
      const origCwd = process.cwd();
      const uploadsDir = path.join(tmpDir, "uploads", "resumes");
      await fs.mkdir(uploadsDir, { recursive: true });
      const filePath = path.join(uploadsDir, "userA-123-abc.pdf");
      await fs.writeFile(filePath, Buffer.from("secret-resume"));

      try {
        process.chdir(tmpDir);
        await localDiskResumeStorage.deleteFile("/uploads/resumes/userA-123-abc.pdf", "userB");
        expect(await fs.readFile(filePath, "utf8")).toBe("secret-resume");
        await localDiskResumeStorage.deleteFile("/uploads/resumes/userA-123-abc.pdf", "userA");
        await expect(fs.access(filePath)).rejects.toThrow();
      } finally {
        process.chdir(origCwd);
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("3. AI Referral Email & LinkedIn Outreach (LangGraph)", () => {
    it("retrieves owned context, includes all 3 few-shot examples, validates 3 alternatives, and never sends Gmail", async () => {
      let capturedSystemPrompt = "";
      let capturedUserPrompt = "";
      let sendCalled = false;

      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        gmailOAuthConfig: GMAIL_CONFIG,
        gmailOAuthAdapter: {
          buildAuthorizationUrl: () => "https://accounts.google.com/o/oauth2/v2/auth",
          async exchangeCode() {
            throw new Error("unused");
          },
          async refreshAccessToken() {
            throw new Error("unused");
          },
          async createDraft() {
            throw new Error("unused");
          },
          async sendMessage() {
            sendCalled = true;
            return { messageId: "m1", threadId: "t1" };
          },
          async revokeToken() {},
        },
        outreachLlmRunner: async ({ systemPrompt, userPrompt }) => {
          capturedSystemPrompt = systemPrompt;
          capturedUserPrompt = userPrompt;
          if (userPrompt.includes("Channel: email")) {
            return JSON.stringify({
              alternatives: [
                {
                  style: "concise",
                  label: "Concise & Direct",
                  subject: "Referral Request for Backend Engineer at Stripe",
                  body: "Hi Ananya, I noticed the Backend Engineer opening at Stripe and wanted to reach out directly. I build full-stack web applications using React, Node.js, and PostgreSQL, with hands-on work on APIs and real-time systems. If you feel my background is a strong fit for the team, would you be comfortable referring me for the role? I would be glad to share my resume and relevant project links. Thanks for your time and consideration! Best, Jordan",
                },
                {
                  style: "project_focused",
                  label: "Project & Experience Focused",
                  subject: "Exploring the Backend Engineer Role at Stripe",
                  body: "Hi Ananya, I came across Stripe's Backend Engineer posting and wanted to connect. Recently I built Collabb, a real-time collaborative code editor using React, Socket.IO, and Redis, alongside API services backed by PostgreSQL. The engineering problems described in the role align closely with the systems I have been focusing on. If you think my experience could be relevant, would you be open to referring me? Happy to send over my resume and live demo link for context. Thanks very much! Best, Jordan",
                },
                {
                  style: "friendly",
                  label: "Friendly & Conversational",
                  subject: "Connecting about Backend Engineer at Stripe",
                  body: "Hi Ananya, hope your week is going well! I spotted the Backend Engineer opening at Stripe and wanted to say hello. My background centers on full-stack and backend engineering with TypeScript, Node.js, and PostgreSQL, and I recently completed a real-time editor project called Collabb. I would really appreciate hearing a quick perspective on the team, and if my background feels like a match, would you be open to a referral? Glad to share my resume anytime. Best, Jordan",
                },
              ],
            });
          }
          return JSON.stringify({
            alternatives: [
              {
                style: "concise",
                label: "Concise & Direct",
                subject: null,
                body: "Hi Ananya, I noticed Stripe is hiring for Backend Engineer. I build full-stack apps with Node.js, React, and PostgreSQL and would love to ask if you're open to referring me. Happy to share my resume!",
              },
              {
                style: "project_focused",
                label: "Project & Experience Focused",
                subject: null,
                body: "Hi Ananya, saw the Backend Engineer role at Stripe. I recently built Collabb (a real-time collaborative editor with Socket.IO and Redis) and APIs in PostgreSQL. If my background aligns, would you consider a referral?",
              },
              {
                style: "friendly",
                label: "Friendly & Conversational",
                subject: null,
                body: "Hi Ananya, hope you're doing well! Came across your profile while exploring the Backend Engineer opening at Stripe. I'd love to learn a bit about the team or referral process if you have a minute. Thanks!",
              },
            ],
          });
        },
        tokenConfig: TOKEN_CONFIG,
      });

      const alice = await registerAndAuth(app, "jordan@example.com", "Jordan");
      const bob = await registerAndAuth(app, "bob-out@example.com", "Bob");

      await request(app).put("/api/profile").set(alice.auth).send({
        summary: "Full-stack engineer focused on reliable APIs and React apps.",
      });
      await request(app).post("/api/profile/skills").set(alice.auth).send({ name: "PostgreSQL" });
      await request(app).post("/api/profile/projects").set(alice.auth).send({
        name: "Collabb",
        description: "Real-time collaborative code editor.",
        technologies: ["React", "Socket.IO", "Redis"],
        projectUrl: "https://collabb.vercel.app/",
        githubUrl: "https://github.com/example/collabb",
      });

      const jobRes = await request(app).post("/api/jobs").set(alice.auth).send({
        company: "Stripe",
        role: "Backend Engineer",
        description: "Build reliable PostgreSQL and Node.js payment APIs.",
        sourceType: "MANUAL",
        status: "SAVED",
      });

      const contactRes = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Ananya",
        company: "Stripe",
        designation: "Staff Engineer",
        email: "ananya@stripe.example",
        sourceType: "MANUAL",
      });

      // Cross-user access denied
      const crossUser = await request(app).post("/api/outreach/generate").set(bob.auth).send({
        channel: "email",
        mode: "standard",
        contactId: contactRes.body.referral.id,
      });
      expect(crossUser.status).toBe(404);

      // Email generation
      const emailRes = await request(app).post("/api/outreach/generate").set(alice.auth).send({
        channel: "email",
        mode: "project_focused",
        contactId: contactRes.body.referral.id,
        jobId: jobRes.body.job.id,
        customInstruction: "Highlight Collabb",
      });
      expect(emailRes.status).toBe(200);
      expect(emailRes.body.alternatives).toHaveLength(3);
      expect(emailRes.body.alternatives.every((a: { subject: string | null }) => Boolean(a.subject))).toBe(true);
      expect(REFERRAL_EMAIL_EXAMPLES).toHaveLength(3);
      for (const ex of REFERRAL_EMAIL_EXAMPLES) {
        expect(capturedUserPrompt).toContain(ex.title);
      }
      expect(capturedUserPrompt).toContain("Highlight Collabb");
      expect(capturedUserPrompt).toContain("Collabb");
      expect(capturedSystemPrompt).toContain("NEVER invent experience");
      expect(sendCalled).toBe(false);

      // LinkedIn generation
      const liRes = await request(app).post("/api/outreach/generate").set(alice.auth).send({
        channel: "linkedin",
        mode: "direct_referral",
        contactId: contactRes.body.referral.id,
      });
      expect(liRes.status).toBe(200);
      expect(liRes.body.alternatives).toHaveLength(3);
      expect(liRes.body.alternatives.every((a: { subject: string | null }) => a.subject === null)).toBe(true);
      expect(LINKEDIN_OUTREACH_EXAMPLES).toHaveLength(3);
      for (const ex of LINKEDIN_OUTREACH_EXAMPLES) {
        expect(capturedUserPrompt).toContain(ex.title);
      }
      expect(sendCalled).toBe(false);
    });

    it("returns honest 503 AI_NOT_CONFIGURED when Gemini key is absent and validates unsafe/duplicate outputs", async () => {
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        outreachLlmRunner: createDefaultGeminiOutreachRunner("", "gemini-2.5-flash"),
        tokenConfig: TOKEN_CONFIG,
      });

      const user = await registerAndAuth(app, "noai@example.com", "NoAI User");
      const contactRes = await request(app).post("/api/referrals").set(user.auth).send({
        name: "Sam",
        company: "Vercel",
        sourceType: "MANUAL",
      });

      const res = await request(app).post("/api/outreach/generate").set(user.auth).send({
        channel: "linkedin",
        mode: "connection",
        contactId: contactRes.body.referral.id,
      });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("AI_NOT_CONFIGURED");
      expect(res.body.error.message).not.toContain("GEMINI_API_KEY");

      // Validator rejects HTML, prompt leaks, markdown, and duplicates
      expect(() =>
        validateOutreachAlternatives(
          [
            {
              style: "concise",
              subject: "Hi",
              body: "<script>alert(1)</script> Hi Sam I would love a referral for the software engineering position at Vercel right away.",
            },
            {
              style: "friendly",
              subject: "Hello",
              body: "STRICT FACTUALITY RULES Hi Sam I would love a referral for the software engineering position at Vercel right away.",
            },
          ],
          "email",
        ),
      ).toThrow();

      expect(() =>
        validateOutreachAlternatives(
          [
            {
              style: "concise",
              subject: null,
              body: "Hi Sam, I noticed Vercel is hiring for a Software Engineer role. I build full-stack web apps with React and Node.js and would appreciate any referral insight.",
            },
            {
              style: "friendly",
              subject: null,
              body: "Hi Sam, I noticed Vercel is hiring for a Software Engineer role. I build full-stack web apps with React and Node.js and would appreciate any referral insight.",
            },
          ],
          "linkedin",
        ),
      ).toThrow();
    });
  });
});
