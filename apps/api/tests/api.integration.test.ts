import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/appError.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import type { GoogleTokenVerifier } from "../src/utils/googleAuth.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";
import { buildSampleResumePdf } from "./pdfFixture.js";

const TEST_TOKEN_CONFIG: TokenConfig = {
  accessSecret: "test-access-secret-minimum-32-chars-ok",
  refreshSecret: "test-refresh-secret-minimum-32-chars-ok",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

function extractRefreshCookie(setCookieHeader: string[] | string | undefined): string | null {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const match = list.find((c) => c.startsWith("applyflow_refresh_token="));
  if (!match) return null;
  return match.split(";")[0]?.split("=")[1] ?? null;
}

describe("ApplyFlow Phase 3 API Integration (Stabilization)", () => {
  let stores: ReturnType<typeof createInMemoryStores>;
  let app: ReturnType<typeof createApp>;
  let savedFiles: Map<string, Buffer>;
  let deletedFiles: string[];

  const mockGoogleVerifier: GoogleTokenVerifier = async (idToken) => {
    if (idToken === "valid-google-token") {
      return {
        googleId: "google-sub-123",
        email: "maya.google@example.com",
        name: "Maya Google",
        emailVerified: true,
      };
    }
    if (idToken === "google-matching-email-user") {
      return {
        googleId: "google-sub-999",
        email: "existing.password@example.com",
        name: "Attacker Or Existing",
        emailVerified: true,
      };
    }
    if (idToken === "google-conflicting-sub") {
      return {
        googleId: "google-sub-different",
        email: "maya.google@example.com",
        name: "Conflicting Google",
        emailVerified: true,
      };
    }
    if (idToken === "unverified-google-token") {
      return {
        googleId: "google-sub-unverified",
        email: "unverified@example.com",
        name: "Unverified User",
        emailVerified: false,
      };
    }
    throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  };

  beforeEach(() => {
    stores = createInMemoryStores();
    savedFiles = new Map();
    deletedFiles = [];
    app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      googleTokenVerifier: mockGoogleVerifier,
      tokenConfig: TEST_TOKEN_CONFIG,
      resumeStorage: {
        async savePdf(userId, buffer) {
          const url = `/uploads/resumes/${userId}-${savedFiles.size}.pdf`;
          savedFiles.set(url, buffer);
          return url;
        },
        async deleteFile(fileUrl) {
          deletedFiles.push(fileUrl);
          savedFiles.delete(fileUrl);
        },
      },
    });
  });

  async function registerUser(
    overrides: Partial<{ name: string; email: string; password: string }> = {},
  ) {
    const payload = {
      name: overrides.name ?? "Aarav Patel",
      email: overrides.email ?? "aarav@example.com",
      password: overrides.password ?? "StrongPass123",
    };
    const res = await request(app).post("/api/auth/register").send(payload);
    return {
      res,
      accessToken: res.body.accessToken as string,
      refreshCookie: extractRefreshCookie(res.headers["set-cookie"]),
      user: res.body.user,
    };
  }

  describe("Authentication & Security", () => {
    it("registers a user, hashes password with bcrypt, sets HttpOnly cookie, and hides sensitive fields", async () => {
      const { res, accessToken, refreshCookie } = await registerUser();

      expect(res.status).toBe(201);
      expect(accessToken).toBeTruthy();
      expect(refreshCookie).toBeTruthy();
      const setCookie = String(res.headers["set-cookie"]?.[0] ?? "");
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("Path=/api/auth");
      expect(setCookie).toContain("SameSite=Lax");
      expect(res.body).not.toHaveProperty("refreshToken");
      expect(res.body).not.toHaveProperty("tokenHash");
      expect(res.body.user).not.toHaveProperty("passwordHash");
      expect(res.body.user).not.toHaveProperty("googleId");
      expect(res.body.user.authProvider).toBe("EMAIL");

      const stored = stores.users[0]!;
      expect(stored.passwordHash).toBeTruthy();
      expect(stored.passwordHash).not.toBe("StrongPass123");
      expect(stored.passwordHash!.startsWith("$2")).toBe(true);
    });

    it("rejects duplicate registrations and weak passwords", async () => {
      await registerUser({ email: "dup@example.com" });
      const duplicate = await request(app).post("/api/auth/register").send({
        name: "Another User",
        email: "dup@example.com",
        password: "StrongPass123",
      });
      expect(duplicate.status).toBe(409);

      const weak = await request(app).post("/api/auth/register").send({
        name: "Weak User",
        email: "weak@example.com",
        password: "short",
      });
      expect(weak.status).toBe(400);
      expect(weak.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("logs in with valid credentials and rejects invalid credentials", async () => {
      await registerUser({ email: "login@example.com", password: "StrongPass123" });

      const ok = await request(app).post("/api/auth/login").send({
        email: "login@example.com",
        password: "StrongPass123",
      });
      expect(ok.status).toBe(200);
      expect(ok.body.accessToken).toBeTruthy();
      expect(ok.body).not.toHaveProperty("refreshToken");
      expect(ok.body.user).not.toHaveProperty("passwordHash");

      const wrongPass = await request(app).post("/api/auth/login").send({
        email: "login@example.com",
        password: "WrongPassword1",
      });
      expect(wrongPass.status).toBe(401);

      const unknown = await request(app).post("/api/auth/login").send({
        email: "missing@example.com",
        password: "StrongPass123",
      });
      expect(unknown.status).toBe(401);
    });

    it("never silently links an existing password account or conflicting googleId on Google Sign-In", async () => {
      // 1. Existing email/password user must NOT be silently linked to Google
      await registerUser({ email: "existing.password@example.com", password: "StrongPass123" });

      const silentLinkAttempt = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "google-matching-email-user" });
      expect(silentLinkAttempt.status).toBe(409);
      expect(silentLinkAttempt.body.error.code).toBe("ACCOUNT_EXISTS_WITH_PASSWORD");
      expect(stores.users[0]?.googleId).toBeNull();

      // 2. Valid Google-only account works and never exposes Google tokens/credentials
      const ok = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "valid-google-token" });
      expect(ok.status).toBe(200);
      expect(ok.body.user.email).toBe("maya.google@example.com");
      expect(ok.body.user.authProvider).toBe("GOOGLE");
      expect(ok.body.user).not.toHaveProperty("googleId");
      expect(ok.body.user).not.toHaveProperty("passwordHash");
      expect(ok.body).not.toHaveProperty("googleAccessToken");
      expect(ok.body).not.toHaveProperty("gmailToken");
      expect(ok.body).not.toHaveProperty("refreshToken");

      // Calling again retrieves the existing Google account
      const second = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "valid-google-token" });
      expect(second.status).toBe(200);
      expect(stores.users).toHaveLength(2);

      // 3. Conflicting Google sub for same email is rejected
      const conflict = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "google-conflicting-sub" });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe("GOOGLE_ACCOUNT_MISMATCH");

      // 4. Unverified email and invalid tokens rejected
      const unverified = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "unverified-google-token" });
      expect(unverified.status).toBe(403);

      const invalid = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "forged-google-token" });
      expect(invalid.status).toBe(401);
    });

    it("rejects expired access tokens, expired refresh tokens, and supports rotation + reuse detection", async () => {
      const { user, refreshCookie } = await registerUser();
      expect(refreshCookie).toBeTruthy();

      const expiredAccess = jwt.sign(
        { sub: user.id, email: user.email, type: "access" },
        TEST_TOKEN_CONFIG.accessSecret,
        { expiresIn: -10 },
      );

      const expiredRes = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${expiredAccess}`);
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.body.error.code).toBe("TOKEN_EXPIRED");

      // Rotate refresh token
      const refreshed = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${refreshCookie}`);
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.accessToken).toBeTruthy();

      const rotatedCookie = extractRefreshCookie(refreshed.headers["set-cookie"]);
      expect(rotatedCookie).toBeTruthy();
      expect(rotatedCookie).not.toBe(refreshCookie);

      // Replaying old revoked token triggers reuse detection & revokes the rotated session too
      const replay = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${refreshCookie}`);
      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe("REFRESH_TOKEN_REUSED");

      const afterRevokeAll = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${rotatedCookie}`);
      expect(afterRevokeAll.status).toBe(401);

      // DB-expired refresh token is rejected with REFRESH_TOKEN_EXPIRED
      const freshLogin = await request(app).post("/api/auth/login").send({
        email: user.email,
        password: "StrongPass123",
      });
      const freshCookie = extractRefreshCookie(freshLogin.headers["set-cookie"]);
      const latestRecord = stores.refreshTokens[stores.refreshTokens.length - 1]!;
      latestRecord.expiresAt = new Date(Date.now() - 10_000);

      const expiredRefreshRes = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${freshCookie}`);
      expect(expiredRefreshRes.status).toBe(401);
      expect(expiredRefreshRes.body.error.code).toBe("REFRESH_TOKEN_EXPIRED");
    });

    it("handles concurrent refresh requests atomically so only one can succeed", async () => {
      const { refreshCookie } = await registerUser();
      expect(refreshCookie).toBeTruthy();

      const [resA, resB] = await Promise.all([
        request(app)
          .post("/api/auth/refresh")
          .set("Cookie", `applyflow_refresh_token=${refreshCookie}`),
        request(app)
          .post("/api/auth/refresh")
          .set("Cookie", `applyflow_refresh_token=${refreshCookie}`),
      ]);

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([200, 401]);

      const failed = resA.status === 401 ? resA : resB;
      expect(failed.body.error.code).toBe("REFRESH_TOKEN_REUSED");

      // Because reuse was detected on the losing concurrent call, the winning token is also revoked
      const winner = resA.status === 200 ? resA : resB;
      const winnerCookie = extractRefreshCookie(winner.headers["set-cookie"]);
      const afterRace = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${winnerCookie}`);
      expect(afterRace.status).toBe(401);
    });

    it("invalidates refresh tokens on logout and clears cookie", async () => {
      const { refreshCookie } = await registerUser();
      const logoutRes = await request(app)
        .post("/api/auth/logout")
        .set("Cookie", `applyflow_refresh_token=${refreshCookie}`);
      expect(logoutRes.status).toBe(200);
      expect(String(logoutRes.headers["set-cookie"]?.[0] ?? "")).toContain("Expires=");

      const afterLogout = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${refreshCookie}`);
      expect(afterLogout.status).toBe(401);
    });

    it("protects private routes and supports credentialed CORS for allowed origins only", async () => {
      expect((await request(app).get("/api/auth/me")).status).toBe(401);
      expect((await request(app).get("/api/profile")).status).toBe(401);
      expect((await request(app).put("/api/profile").send({ summary: "hi" })).status).toBe(401);
      expect((await request(app).post("/api/profile/skills").send({ name: "React" })).status).toBe(
        401,
      );
      expect(
        (await request(app).get("/api/profile").set("Authorization", "Bearer bad-token")).status,
      ).toBe(401);

      const allowedCors = await request(app)
        .options("/api/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Access-Control-Request-Method", "POST");
      expect(allowedCors.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
      expect(allowedCors.headers["access-control-allow-credentials"]).toBe("true");

      const deniedCors = await request(app)
        .get("/api/health")
        .set("Origin", "https://evil.example.com");
      expect(deniedCors.status).toBe(403);
      expect(deniedCors.body.error.code).toBe("CORS_ORIGIN_DENIED");
    });
  });

  describe("Career Profile CRUD & Data Isolation", () => {
    it("supports full CRUD on profile, skills, education, projects, experience, and media", async () => {
      const { accessToken } = await registerUser();
      const auth = { Authorization: `Bearer ${accessToken}` };

      const updateProf = await request(app)
        .put("/api/profile")
        .set(auth)
        .send({ name: "Aarav K. Patel", summary: "Full-stack engineer building SaaS tools." });
      expect(updateProf.status).toBe(200);
      expect(updateProf.body.user.name).toBe("Aarav K. Patel");

      const createSkill = await request(app)
        .post("/api/profile/skills")
        .set(auth)
        .send({ name: "TypeScript" });
      expect(createSkill.status).toBe(201);
      const skillId = createSkill.body.skill.id as string;

      expect(
        (
          await request(app)
            .put(`/api/profile/skills/${skillId}`)
            .set(auth)
            .send({ name: "TypeScript 5" })
        ).status,
      ).toBe(200);

      const createEdu = await request(app)
        .post("/api/profile/education")
        .set(auth)
        .send({
          institution: "NITK Surathkal",
          degree: "B.Tech",
          fieldOfStudy: "Computer Science",
          startDate: "2019-08-01",
          endDate: "2023-05-01",
          description: "CGPA 8.9",
        });
      expect(createEdu.status).toBe(201);
      const eduId = createEdu.body.education.id as string;

      const createProj = await request(app)
        .post("/api/profile/projects")
        .set(auth)
        .send({
          name: "ApplyFlow",
          description: "Application tracking dashboard",
          technologies: ["Next.js", "Express", "Prisma"],
          projectUrl: "https://applyflow.example.com",
          githubUrl: "https://github.com/example/applyflow",
        });
      expect(createProj.status).toBe(201);
      const projId = createProj.body.project.id as string;

      const createExp = await request(app)
        .post("/api/profile/experience")
        .set(auth)
        .send({
          company: "CloudMetric Labs",
          designation: "Software Engineer",
          description: "Built modular frontend systems.",
          startDate: "2023-07-01",
          endDate: null,
        });
      expect(createExp.status).toBe(201);
      const expId = createExp.body.experience.id as string;

      const createMedia = await request(app)
        .post("/api/profile/media")
        .set(auth)
        .send({
          type: "INTRO_VIDEO",
          title: "Intro Pitch",
          mediaUrl: "https://www.loom.com/share/intro-example",
        });
      expect(createMedia.status).toBe(201);
      const mediaId = createMedia.body.media.id as string;

      const full = await request(app).get("/api/profile").set(auth);
      expect(full.status).toBe(200);
      expect(full.body.user).not.toHaveProperty("passwordHash");
      expect(full.body.user).not.toHaveProperty("googleId");
      expect(full.body.skills).toHaveLength(1);
      expect(full.body.education).toHaveLength(1);
      expect(full.body.projects).toHaveLength(1);
      expect(full.body.experience).toHaveLength(1);
      expect(full.body.media).toHaveLength(1);

      expect((await request(app).delete(`/api/profile/skills/${skillId}`).set(auth)).status).toBe(
        204,
      );
      expect((await request(app).delete(`/api/profile/education/${eduId}`).set(auth)).status).toBe(
        204,
      );
      expect((await request(app).delete(`/api/profile/projects/${projId}`).set(auth)).status).toBe(
        204,
      );
      expect(
        (await request(app).delete(`/api/profile/experience/${expId}`).set(auth)).status,
      ).toBe(204);
      expect((await request(app).delete(`/api/profile/media/${mediaId}`).set(auth)).status).toBe(
        204,
      );
    });

    it("enforces strict user-level data isolation across every CRUD operation", async () => {
      const userA = await registerUser({ email: "alice@example.com", name: "Alice" });
      const userB = await registerUser({ email: "bob@example.com", name: "Bob" });

      const authA = { Authorization: `Bearer ${userA.accessToken}` };
      const authB = { Authorization: `Bearer ${userB.accessToken}` };

      const skillA = await request(app)
        .post("/api/profile/skills")
        .set(authA)
        .send({ name: "PostgreSQL" });
      const eduA = await request(app).post("/api/profile/education").set(authA).send({
        institution: "Private Univ",
        degree: "M.S.",
        fieldOfStudy: "CS",
      });
      const projA = await request(app).post("/api/profile/projects").set(authA).send({
        name: "Secret Project",
        description: "Alice private build",
        technologies: ["Node.js"],
      });
      const expA = await request(app).post("/api/profile/experience").set(authA).send({
        company: "Private Corp",
        designation: "Engineer",
        description: "Confidential work",
      });
      const mediaA = await request(app).post("/api/profile/media").set(authA).send({
        type: "PROJECT_VIDEO",
        title: "Private Demo",
        mediaUrl: "https://loom.com/share/private-demo",
      });

      const pdfBuffer = buildSampleResumePdf(["Alice Resume", "Skills", "PostgreSQL"]);
      const aliceUpload = await request(app)
        .post("/api/profile/resume")
        .set(authA)
        .attach("resume", pdfBuffer, { filename: "alice.pdf", contentType: "application/pdf" });
      expect(aliceUpload.status).toBe(201);

      // Bob cannot see any of Alice's records
      const bobProfile = await request(app).get("/api/profile").set(authB);
      expect(bobProfile.body.skills).toHaveLength(0);
      expect(bobProfile.body.education).toHaveLength(0);
      expect(bobProfile.body.projects).toHaveLength(0);
      expect(bobProfile.body.experience).toHaveLength(0);
      expect(bobProfile.body.media).toHaveLength(0);
      expect(bobProfile.body.resume).toBeNull();
      expect((await request(app).get("/api/profile/resume").set(authB)).body.resume).toBeNull();

      // Bob cannot update or delete ANY of Alice's records
      expect(
        (
          await request(app)
            .put(`/api/profile/skills/${skillA.body.skill.id}`)
            .set(authB)
            .send({ name: "Hacked" })
        ).status,
      ).toBe(404);
      expect(
        (await request(app).delete(`/api/profile/skills/${skillA.body.skill.id}`).set(authB))
          .status,
      ).toBe(404);

      expect(
        (
          await request(app)
            .put(`/api/profile/education/${eduA.body.education.id}`)
            .set(authB)
            .send({ degree: "PhD" })
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .delete(`/api/profile/education/${eduA.body.education.id}`)
            .set(authB)
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app)
            .put(`/api/profile/projects/${projA.body.project.id}`)
            .set(authB)
            .send({ name: "Tampered" })
        ).status,
      ).toBe(404);
      expect(
        (await request(app).delete(`/api/profile/projects/${projA.body.project.id}`).set(authB))
          .status,
      ).toBe(404);

      expect(
        (
          await request(app)
            .put(`/api/profile/experience/${expA.body.experience.id}`)
            .set(authB)
            .send({ designation: "CEO" })
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .delete(`/api/profile/experience/${expA.body.experience.id}`)
            .set(authB)
        ).status,
      ).toBe(404);

      expect(
        (await request(app).delete(`/api/profile/media/${mediaA.body.media.id}`).set(authB)).status,
      ).toBe(404);
    });
  });

  describe("Resume Upload, Parsing, Non-Overwrite & Cleanup", () => {
    it("parses PDF, preserves manually edited summary, and deduplicates on re-upload", async () => {
      const { accessToken } = await registerUser();
      const auth = { Authorization: `Bearer ${accessToken}` };

      // User manually sets summary BEFORE uploading resume
      await request(app)
        .put("/api/profile")
        .set(auth)
        .send({ summary: "My hand-crafted summary must stay intact." });

      const pdfBuffer = buildSampleResumePdf([
        "Aarav Patel",
        "Summary",
        "Parsed summary from resume file.",
        "Skills",
        "TypeScript, React, Next.js, Node.js, PostgreSQL, Prisma",
        "Education",
        "NITK Surathkal | B.Tech | Computer Science | 2019 - 2023",
        "Experience",
        "Software Engineer | CloudMetric Labs | 2023 - Present",
        "- Built accessible dashboards and Express APIs",
        "Projects",
        "ApplyFlow | Job tracking workspace using Next.js and PostgreSQL https://github.com/example/applyflow",
      ]);

      const firstUpload = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", pdfBuffer, { filename: "resume.pdf", contentType: "application/pdf" });

      expect(firstUpload.status).toBe(201);
      expect(firstUpload.body.parsed.skills).toContain("TypeScript");
      expect(firstUpload.body.parsed.summary).toContain("Parsed summary");

      const afterFirst = await request(app).get("/api/profile").set(auth);
      expect(afterFirst.body.profile.summary).toBe("My hand-crafted summary must stay intact.");
      const skillCount = afterFirst.body.skills.length;
      const eduCount = afterFirst.body.education.length;
      const projCount = afterFirst.body.projects.length;
      const expCount = afterFirst.body.experience.length;
      expect(skillCount).toBeGreaterThan(0);

      // Re-upload same PDF — should NOT duplicate structured records
      const secondUpload = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", pdfBuffer, { filename: "resume-v2.pdf", contentType: "application/pdf" });
      expect(secondUpload.status).toBe(201);

      const afterSecond = await request(app).get("/api/profile").set(auth);
      expect(afterSecond.body.skills).toHaveLength(skillCount);
      expect(afterSecond.body.education).toHaveLength(eduCount);
      expect(afterSecond.body.projects).toHaveLength(projCount);
      expect(afterSecond.body.experience).toHaveLength(expCount);
      expect(afterSecond.body.profile.summary).toBe("My hand-crafted summary must stay intact.");
    });

    it("cleans up uploaded PDF file if database persistence fails", async () => {
      const failingRepo = {
        ...stores.profileRepository,
        async saveResume() {
          throw new Error("Simulated DB write failure");
        },
      };
      const failingApp = createApp({
        authRepository: stores.authRepository,
        profileRepository: failingRepo,
        googleTokenVerifier: mockGoogleVerifier,
        tokenConfig: TEST_TOKEN_CONFIG,
        resumeStorage: {
          async savePdf(userId, buffer) {
            const url = `/uploads/resumes/${userId}-orphan.pdf`;
            savedFiles.set(url, buffer);
            return url;
          },
          async deleteFile(fileUrl) {
            deletedFiles.push(fileUrl);
            savedFiles.delete(fileUrl);
          },
        },
      });

      const reg = await request(failingApp).post("/api/auth/register").send({
        name: "Cleanup Tester",
        email: "cleanup@example.com",
        password: "StrongPass123",
      });

      const pdfBuffer = buildSampleResumePdf(["Cleanup Test", "Skills", "TypeScript"]);
      const uploadRes = await request(failingApp)
        .post("/api/profile/resume")
        .set("Authorization", `Bearer ${reg.body.accessToken}`)
        .attach("resume", pdfBuffer, { filename: "resume.pdf", contentType: "application/pdf" });

      expect(uploadRes.status).toBe(500);
      expect(deletedFiles).toHaveLength(1);
      expect(savedFiles.size).toBe(0);
    });

    it("rejects non-PDF files, spoofed PDF headers, corrupt PDFs, missing files, and oversized files", async () => {
      const { accessToken } = await registerUser();
      const auth = { Authorization: `Bearer ${accessToken}` };

      const missing = await request(app).post("/api/profile/resume").set(auth);
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe("MISSING_FILE");

      const wrongType = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", Buffer.from("hello world"), {
          filename: "notes.txt",
          contentType: "text/plain",
        });
      expect(wrongType.status).toBe(400);
      expect(wrongType.body.error.code).toBe("INVALID_FILE_TYPE");

      const spoofedPdf = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", Buffer.from("not actually a pdf"), {
          filename: "fake.pdf",
          contentType: "application/pdf",
        });
      expect(spoofedPdf.status).toBe(400);
      expect(spoofedPdf.body.error.code).toBe("INVALID_PDF_FILE");

      const corruptPdf = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", Buffer.from("%PDF-1.4\nGARBAGE CORRUPTED CONTENT"), {
          filename: "corrupt.pdf",
          contentType: "application/pdf",
        });
      expect(corruptPdf.status).toBe(400);
      expect(corruptPdf.body.error.code).toBe("PDF_PARSE_FAILED");

      const oversized = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", Buffer.alloc(6 * 1024 * 1024, 0), {
          filename: "huge.pdf",
          contentType: "application/pdf",
        });
      expect(oversized.status).toBe(413);
      expect(oversized.body.error.code).toBe("FILE_TOO_LARGE");

      expect(savedFiles.size).toBe(0);

      // Uploaded files are never publicly served via static middleware
      const staticCheck = await request(app).get("/uploads/resumes/anything.pdf");
      expect(staticCheck.status).toBe(404);
    });
  });
});
