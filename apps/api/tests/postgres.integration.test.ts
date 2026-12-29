import { disconnectDatabase, prisma } from "@applyflow/database";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/appError.js";
import type { GoogleTokenVerifier } from "../src/utils/googleAuth.js";
import { buildSampleResumePdf } from "./pdfFixture.js";

const targetDbUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "";
const hasDatabaseUrl = Boolean(targetDbUrl);
const isRemoteNeon = /neon\.tech/i.test(targetDbUrl);

const TOKEN_CONFIG = {
  accessSecret: "pg-test-access-secret-minimum-32-chars",
  refreshSecret: "pg-test-refresh-secret-minimum-32-chars",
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

/**
 * Real PostgreSQL integration & Phase 3 regression suite using actual Prisma repositories.
 * Zero in-memory repositories. Refuses to run destructive cleanup against Neon remote URLs.
 */
describe.skipIf(!hasDatabaseUrl || isRemoteNeon)(
  "ApplyFlow — Real PostgreSQL Integration & Regression (Phase 3 + Phase 4)",
  () => {
    const runTag = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const emailA = `pg-alice-${runTag}@example.com`;
    const emailB = `pg-bob-${runTag}@example.com`;
    const emailGoogle = `pg-google-${runTag}@example.com`;
    const googleSub = `google-sub-pg-${runTag}`;

    const mockGoogleVerifier: GoogleTokenVerifier = async (idToken) => {
      if (idToken === "pg-valid-google") {
        return {
          googleId: googleSub,
          email: emailGoogle,
          name: "Postgres Google User",
          emailVerified: true,
        };
      }
      if (idToken === "pg-collision-with-alice") {
        return {
          googleId: `google-sub-other-${runTag}`,
          email: emailA,
          name: "Attempted Link",
          emailVerified: true,
        };
      }
      if (idToken.startsWith("pg-google|")) {
        const [, sub, email, name] = idToken.split("|");
        if (sub && email) {
          return {
            googleId: sub,
            email: email.toLowerCase(),
            name: name || "Postgres Google User",
            emailVerified: true,
          };
        }
      }
      throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
    };

    const googleTokenFor = (email: string, name: string) =>
      `pg-google|google-sub-${email.toLowerCase()}|${email.toLowerCase()}|${name}`;

    const makeApp = () =>
      createApp({
        googleTokenVerifier: mockGoogleVerifier,
        tokenConfig: TOKEN_CONFIG,
      });

    beforeAll(async () => {
      if (isRemoteNeon) {
        throw new Error("Refusing to run destructive PostgreSQL tests against a Neon URL.");
      }
      await prisma.$queryRaw`SELECT 1`;
    });

    afterAll(async () => {
      await prisma.user.deleteMany({
        where: { email: { in: [emailA, emailB, emailGoogle] } },
      });
      await disconnectDatabase();
    });

    it("Phase 3 regression: auth, Google Sign-In, refresh rotation, logout, protected profile, CRUD, and PDF resume", async () => {
      const app = makeApp();

      // Unauthenticated protected routes must return 401
      expect((await request(app).get("/api/profile")).status).toBe(401);
      expect((await request(app).get("/api/jobs")).status).toBe(401);
      expect((await request(app).get("/api/referrals")).status).toBe(401);

      // Removed email/password auth endpoints return 404
      expect(
        (
          await request(app)
            .post("/api/auth/register")
            .send({ name: "Alice", email: emailA, password: "StrongPassword123" })
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .post("/api/auth/login")
            .send({ email: emailA, password: "StrongPassword123" })
        ).status,
      ).toBe(404);

      // Sign in Alice via Google OAuth
      const regA = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailA, "Postgres Alice") });
      expect(regA.status).toBe(200);
      expect(regA.body.user.authProvider).toBe("GOOGLE");
      const userAId = regA.body.user.id as string;

      // Returning Google login returns existing user without duplicate creation
      const goodLogin = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailA, "Postgres Alice") });
      expect(goodLogin.status).toBe(200);
      expect(goodLogin.body.user.id).toBe(userAId);
      const cookieA = extractRefreshCookie(goodLogin.headers["set-cookie"]);
      expect(cookieA).toBeTruthy();

      // Concurrent refresh rotation against real PostgreSQL conditional updateMany
      const [r1, r2] = await Promise.all([
        request(app).post("/api/auth/refresh").set("Cookie", `applyflow_refresh_token=${cookieA}`),
        request(app).post("/api/auth/refresh").set("Cookie", `applyflow_refresh_token=${cookieA}`),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 401]);
      const winner = r1.status === 200 ? r1 : r2;
      const rotatedCookie = extractRefreshCookie(winner.headers["set-cookie"]);
      expect(rotatedCookie).toBeTruthy();

      // Because concurrent replay triggered reuse detection, rotated token is revoked too
      const afterReuse = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${rotatedCookie}`);
      expect(afterReuse.status).toBe(401);

      // Fresh Google login -> single rotation -> logout revokes token
      const login2 = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailA, "Postgres Alice") });
      const cookie2 = extractRefreshCookie(login2.headers["set-cookie"]);
      const rotateOk = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${cookie2}`);
      expect(rotateOk.status).toBe(200);
      const cookie3 = extractRefreshCookie(rotateOk.headers["set-cookie"]);
      const authA = { Authorization: `Bearer ${rotateOk.body.accessToken as string}` };

      const logoutRes = await request(app)
        .post("/api/auth/logout")
        .set("Cookie", `applyflow_refresh_token=${cookie3}`);
      expect(logoutRes.status).toBe(200);
      expect(
        (
          await request(app)
            .post("/api/auth/refresh")
            .set("Cookie", `applyflow_refresh_token=${cookie3}`)
        ).status,
      ).toBe(401);

      // Google Sign-In backend integration against real PostgreSQL
      const googleOk = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "pg-valid-google" });
      expect(googleOk.status).toBe(200);
      expect(googleOk.body.user.authProvider).toBe("GOOGLE");

      const googleSecond = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "pg-valid-google" });
      expect(googleSecond.status).toBe(200);
      expect(googleSecond.body.user.id).toBe(googleOk.body.user.id);

      // Conflicting Google sub for existing Google email rejected with 409
      const conflictGoogle = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "pg-collision-with-alice" });
      expect(conflictGoogle.status).toBe(409);

      // Authenticate Bob via Google OAuth for isolation checks
      const regB = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailB, "Postgres Bob") });
      expect(regB.status).toBe(200);
      const authB = { Authorization: `Bearer ${regB.body.accessToken as string}` };

      // Profile CRUD & unique constraint
      expect(
        (await request(app).put("/api/profile").set(authA).send({ summary: "Backend engineer" }))
          .status,
      ).toBe(200);
      const skillA = await request(app)
        .post("/api/profile/skills")
        .set(authA)
        .send({ name: "PostgreSQL" });
      expect(skillA.status).toBe(201);
      expect(
        (await request(app).post("/api/profile/skills").set(authA).send({ name: "PostgreSQL" }))
          .status,
      ).toBe(409);
      expect(
        (await request(app).delete(`/api/profile/skills/${skillA.body.skill.id}`).set(authB))
          .status,
      ).toBe(404);

      expect(
        (
          await request(app).post("/api/profile/education").set(authA).send({
            institution: "State Univ",
            degree: "B.S.",
            fieldOfStudy: "CS",
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await request(app).post("/api/profile/projects").set(authA).send({
            name: "ApplyFlow",
            description: "Job tracker",
            technologies: ["TypeScript", "Prisma"],
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await request(app).post("/api/profile/experience").set(authA).send({
            company: "Acme",
            designation: "SWE",
            description: "APIs",
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await request(app).post("/api/profile/media").set(authA).send({
            type: "INTRO_VIDEO",
            title: "Intro",
            mediaUrl: "https://loom.com/share/intro",
          })
        ).status,
      ).toBe(201);

      // Resume PDF upload & parsing persisted in PostgreSQL
      const pdfBuffer = buildSampleResumePdf([
        "Postgres Alice",
        "Skills",
        "PostgreSQL, Prisma, TypeScript",
      ]);
      const upload = await request(app)
        .post("/api/profile/resume")
        .set(authA)
        .attach("resume", pdfBuffer, { filename: "alice.pdf", contentType: "application/pdf" });
      expect(upload.status).toBe(201);
      expect(upload.body.parsed.skills).toContain("Prisma");

      // Confirm Alice's profile exists in DB
      const aliceCount = await prisma.skill.count({ where: { userId: userAId } });
      expect(aliceCount).toBeGreaterThanOrEqual(1);
    });

    it("Phase 4 integration: Jobs & Referrals CRUD, filters, pagination, status counts, duplicate priority, isolation", async () => {
      const app = makeApp();

      const loginA = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailA, "Postgres Alice") });
      const loginB = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailB, "Postgres Bob") });
      const authA = { Authorization: `Bearer ${loginA.body.accessToken as string}` };
      const authB = { Authorization: `Bearer ${loginB.body.accessToken as string}` };

      // Create 4 jobs for Alice across statuses
      const jobSpecs = [
        { company: "Acme Corp", role: "Platform Engineer", status: "SAVED" },
        { company: "Beta Labs", role: "Frontend Engineer", status: "APPLIED" },
        { company: "Acme Corp", role: "Staff Backend Engineer", status: "INTERVIEW" },
        { company: "Gamma Cloud", role: "Full-Stack Engineer", status: "APPLIED" },
      ];
      const createdIds: string[] = [];
      for (const spec of jobSpecs) {
        const res = await request(app).post("/api/jobs").set(authA).send({
          company: spec.company,
          role: spec.role,
          description: "PostgreSQL-backed role.",
          status: spec.status,
          sourceType: "MANUAL",
        });
        expect(res.status).toBe(201);
        createdIds.push(res.body.job.id as string);
      }

      // Pagination & status counts
      const page1 = await request(app).get("/api/jobs?page=1&limit=2&sort=newest").set(authA);
      expect(page1.status).toBe(200);
      expect(page1.body.jobs).toHaveLength(2);
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });
      expect(page1.body.statusCounts.SAVED).toBe(1);
      expect(page1.body.statusCounts.APPLIED).toBe(2);
      expect(page1.body.statusCounts.INTERVIEW).toBe(1);

      // Search & status filter
      const searchAcme = await request(app).get("/api/jobs?search=acme").set(authA);
      expect(searchAcme.status).toBe(200);
      expect(searchAcme.body.jobs).toHaveLength(2);

      const filterApplied = await request(app).get("/api/jobs?status=APPLIED").set(authA);
      expect(filterApplied.body.jobs).toHaveLength(2);

      // Update job & status
      const updatedJob = await request(app)
        .put(`/api/jobs/${createdIds[0]}`)
        .set(authA)
        .send({ role: "Senior Platform Engineer", location: "Remote" });
      expect(updatedJob.status).toBe(200);
      expect(updatedJob.body.job.role).toBe("Senior Platform Engineer");

      const statusRes = await request(app)
        .patch(`/api/jobs/${createdIds[0]}/status`)
        .set(authA)
        .send({ status: "OFFER" });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.job.status).toBe("OFFER");

      // Cross-user isolation (Bob -> 404)
      expect((await request(app).get(`/api/jobs/${createdIds[0]}`).set(authB)).status).toBe(404);
      expect(
        (await request(app).put(`/api/jobs/${createdIds[0]}`).set(authB).send({ role: "Steal" }))
          .status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/jobs/${createdIds[0]}/status`)
            .set(authB)
            .send({ status: "ARCHIVED" })
        ).status,
      ).toBe(404);
      expect((await request(app).delete(`/api/jobs/${createdIds[0]}`).set(authB)).status).toBe(404);

      // Delete one job
      expect((await request(app).delete(`/api/jobs/${createdIds[3]}`).set(authA)).status).toBe(204);
      expect((await request(app).get(`/api/jobs/${createdIds[3]}`).set(authA)).status).toBe(404);

      // Referrals CRUD + duplicate priority
      const ref1 = await request(app).post("/api/referrals").set(authA).send({
        name: "Ananya Rao",
        company: "Acme Corp",
        designation: "Staff Engineer",
        email: "ananya@acme.example",
        linkedinUrl: "https://www.linkedin.com/in/ananya-rao/",
      });
      expect(ref1.status).toBe(201);

      // Priority 1: email duplicate
      const dupEmail = await request(app).post("/api/referrals").set(authA).send({
        name: "Other",
        company: "Other Co",
        email: "ANANYA@acme.example",
      });
      expect(dupEmail.status).toBe(409);
      expect(dupEmail.body.error.matchReason).toBe("EMAIL");
      expect(dupEmail.body.error.existingContact.id).toBe(ref1.body.referral.id);

      // Priority 2: LinkedIn duplicate
      const dupLinkedin = await request(app).post("/api/referrals").set(authA).send({
        name: "Other",
        company: "Other Co",
        linkedinUrl: "http://linkedin.com/in/ananya-rao?trk=feed",
      });
      expect(dupLinkedin.status).toBe(409);
      expect(dupLinkedin.body.error.matchReason).toBe("LINKEDIN_URL");

      // Priority 3: company + normalized name duplicate
      const dupCompanyName = await request(app).post("/api/referrals").set(authA).send({
        name: "  ananya  rao ",
        company: "acme corp",
      });
      expect(dupCompanyName.status).toBe(409);
      expect(dupCompanyName.body.error.matchReason).toBe("COMPANY_AND_NAME");

      // Same name at different company allowed
      const ref2 = await request(app).post("/api/referrals").set(authA).send({
        name: "Ananya Rao",
        company: "Beta Labs",
        designation: "Senior SWE",
      });
      expect(ref2.status).toBe(201);

      // Search & company filter
      const byCompany = await request(app).get("/api/referrals?company=Beta%20Labs").set(authA);
      expect(byCompany.status).toBe(200);
      expect(byCompany.body.referrals).toHaveLength(1);
      expect(byCompany.body.companies).toEqual(["Acme Corp", "Beta Labs"]);

      // Update & delete
      const refUpdated = await request(app)
        .put(`/api/referrals/${ref1.body.referral.id}`)
        .set(authA)
        .send({ designation: "Principal Engineer" });
      expect(refUpdated.status).toBe(200);
      expect(refUpdated.body.referral.designation).toBe("Principal Engineer");

      // Bob cannot read/edit/delete Alice's referral
      expect(
        (await request(app).get(`/api/referrals/${ref1.body.referral.id}`).set(authB)).status,
      ).toBe(404);
      expect(
        (await request(app).delete(`/api/referrals/${ref1.body.referral.id}`).set(authB)).status,
      ).toBe(404);

      expect(
        (await request(app).delete(`/api/referrals/${ref2.body.referral.id}`).set(authA)).status,
      ).toBe(204);
    });

    it("persists data across API restart (disconnect + fresh app instance) and cascades deletes via FK", async () => {
      // Simulate API restart: disconnect Prisma and create a brand-new Express app instance
      await disconnectDatabase();
      const restartedApp = makeApp();

      const loginA = await request(restartedApp)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailA, "Postgres Alice") });
      expect(loginA.status).toBe(200);
      const authA = { Authorization: `Bearer ${loginA.body.accessToken as string}` };

      const persistedJobs = await request(restartedApp).get("/api/jobs").set(authA);
      expect(persistedJobs.status).toBe(200);
      expect(persistedJobs.body.pagination.total).toBe(3);
      expect(persistedJobs.body.statusCounts.OFFER).toBe(1);

      const persistedReferrals = await request(restartedApp).get("/api/referrals").set(authA);
      expect(persistedReferrals.status).toBe(200);
      expect(persistedReferrals.body.pagination.total).toBe(1);
      expect(persistedReferrals.body.referrals[0].designation).toBe("Principal Engineer");

      // Foreign key cascade delete test on User -> child tables
      const cascadeEmail = `pg-cascade-${runTag}@example.com`;
      const regC = await request(restartedApp)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(cascadeEmail, "Cascade User") });
      expect(regC.status).toBe(200);
      const cascadeUserId = regC.body.user.id as string;
      const authC = { Authorization: `Bearer ${regC.body.accessToken as string}` };

      await request(restartedApp).post("/api/jobs").set(authC).send({
        company: "Cascade Co",
        role: "Engineer",
        description: "Cascade test",
      });
      await request(restartedApp).post("/api/referrals").set(authC).send({
        name: "Cascade Contact",
        company: "Cascade Co",
      });
      await request(restartedApp).post("/api/profile/skills").set(authC).send({
        name: "SQL",
      });

      expect(await prisma.job.count({ where: { userId: cascadeUserId } })).toBe(1);
      expect(await prisma.referralContact.count({ where: { userId: cascadeUserId } })).toBe(1);
      expect(await prisma.skill.count({ where: { userId: cascadeUserId } })).toBe(1);
      expect(await prisma.refreshToken.count({ where: { userId: cascadeUserId } })).toBe(1);

      await prisma.user.delete({ where: { id: cascadeUserId } });

      expect(await prisma.job.count({ where: { userId: cascadeUserId } })).toBe(0);
      expect(await prisma.referralContact.count({ where: { userId: cascadeUserId } })).toBe(0);
      expect(await prisma.skill.count({ where: { userId: cascadeUserId } })).toBe(0);
      expect(await prisma.userProfile.count({ where: { userId: cascadeUserId } })).toBe(0);
      expect(await prisma.refreshToken.count({ where: { userId: cascadeUserId } })).toBe(0);

      // Phase 5: GmailConnection encrypted storage & FK cascade in real PostgreSQL
      const gmailEmail = `pg-gmail-${runTag}@example.com`;
      const regG = await request(restartedApp)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(gmailEmail, "Gmail Cascade User") });
      expect(regG.status).toBe(200);
      const gmailUserId = regG.body.user.id as string;
      await prisma.gmailConnection.create({
        data: {
          userId: gmailUserId,
          gmailEmail,
          accessTokenEncrypted: "iv:tag:cipher-access",
          refreshTokenEncrypted: "iv:tag:cipher-refresh",
          scope: "openid email https://www.googleapis.com/auth/gmail.send",
        },
      });
      expect(await prisma.gmailConnection.count({ where: { userId: gmailUserId } })).toBe(1);
      await prisma.gmailMessageLog.create({
        data: {
          userId: gmailUserId,
          action: "SENT",
          idempotencyKey: `pg-idem-${runTag}`,
          gmailMessageId: "msg-pg-1",
          recipientEmail: "test@example.com",
          subject: "Test",
        },
      });
      await expect(
        prisma.gmailMessageLog.create({
          data: {
            userId: gmailUserId,
            action: "SENT",
            idempotencyKey: `pg-idem-${runTag}`,
            gmailMessageId: "msg-pg-dup",
            recipientEmail: "test@example.com",
            subject: "Dup",
          },
        }),
      ).rejects.toThrow();
      expect(await prisma.gmailMessageLog.count({ where: { userId: gmailUserId } })).toBe(1);
      await prisma.user.delete({ where: { id: gmailUserId } });
      expect(await prisma.gmailConnection.count({ where: { userId: gmailUserId } })).toBe(0);
      expect(await prisma.gmailMessageLog.count({ where: { userId: gmailUserId } })).toBe(0);
    });

    it("Stabilization regression (real PostgreSQL): Google-only auth, isolated guest sessions, resume Projects vs Experience separation, deduplication, and profile persistence", async () => {
      const app = makeApp();
      const stabEmail = `pg-stab-${runTag}@example.com`;

      // Guest Mode creates isolated PostgreSQL workspace and enforces permanent write restriction
      const guestRes = await request(app).post("/api/auth/guest");
      expect(guestRes.status).toBe(200);
      expect(guestRes.body.user.isGuest).toBe(true);
      const guestId = guestRes.body.user.id as string;
      const guestAuth = { Authorization: `Bearer ${guestRes.body.accessToken as string}` };
      expect((await request(app).get("/api/jobs").set(guestAuth)).body.jobs.length).toBeGreaterThanOrEqual(8);
      expect(
        (
          await request(app).post("/api/jobs").set(guestAuth).send({
            company: "Blocked",
            role: "Role",
            description: "Desc",
          })
        ).status,
      ).toBe(403);
      await prisma.user.delete({ where: { id: guestId } });

      const reg = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(stabEmail, "Stab User") });
      expect(reg.status).toBe(200);
      const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

      // Invalid Google token rejected safely with 401
      const badGoogle = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "forged-google-token-value" });
      expect(badGoogle.status).toBe(401);

      // Upload resume with Collabb, AutoDesk, Tracker.io and VerveGen Tech Pvt Ltd
      const resumePdf = buildSampleResumePdf([
        "Aman Sharma",
        "WORK EXPERIENCE",
        "Software Engineering Intern | VerveGen Tech Pvt Ltd | June 2023 - August 2023",
        "- Built reusable UI modules",
        "PROJECTS",
        "Collabb - Real-Time Collaborative Code Editor | React.js, Node.js, Redis https://github.com/aman/collabb",
        "AutoDesk - Support Ticket Management System | Node.js, MongoDB https://github.com/aman/autodesk",
        "Tracker.io - Gamified DSA Progress Tracker | OAuth 2.0, JWT https://github.com/aman/tracker",
      ]);

      const up1 = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", resumePdf, { filename: "r1.pdf", contentType: "application/pdf" });
      expect(up1.status).toBe(201);

      // Re-upload same resume: zero duplicates
      const up2 = await request(app)
        .post("/api/profile/resume")
        .set(auth)
        .attach("resume", resumePdf, { filename: "r2.pdf", contentType: "application/pdf" });
      expect(up2.status).toBe(201);

      const profileRes = await request(app).get("/api/profile").set(auth);
      expect(profileRes.status).toBe(200);
      expect(profileRes.body.experience).toHaveLength(1);
      expect(profileRes.body.experience[0].company).toBe("VerveGen Tech Pvt Ltd");
      expect(profileRes.body.projects).toHaveLength(3);
      expect(profileRes.body.projects.map((p: { name: string }) => p.name)).toEqual([
        "AutoDesk",
        "Collabb",
        "Tracker.io",
      ]);

      // Edit profile & verify persistence across fresh query
      const edited = await request(app)
        .put("/api/profile")
        .set(auth)
        .send({ name: "Aman Sharma Updated", summary: "Full-stack engineer" });
      expect(edited.status).toBe(200);

      const refetched = await request(app).get("/api/profile").set(auth);
      expect(refetched.body.user.name).toBe("Aman Sharma Updated");
      expect(refetched.body.profile.summary).toBe("Full-stack engineer");

      // Cleanup
      await prisma.user.delete({ where: { id: reg.body.user.id as string } });
    });

    it("repairs misclassified projects and corrupted internship rows idempotently in real PostgreSQL with user isolation", async () => {
      const app = makeApp();
      const userAEmail = `pg-repair-a-${runTag}@example.com`;
      const userBEmail = `pg-repair-b-${runTag}@example.com`;

      const regA = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(userAEmail, "Repair User A") });
      const regB = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(userBEmail, "Repair User B") });
      expect(regA.status).toBe(200);
      expect(regB.status).toBe(200);
      const userAId = regA.body.user.id as string;
      const userBId = regB.body.user.id as string;
      const authA = { Authorization: `Bearer ${regA.body.accessToken as string}` };
      const authB = { Authorization: `Bearer ${regB.body.accessToken as string}` };

      // Store resume extractedText matching legacy broken parse scenario
      await prisma.resume.create({
        data: {
          userId: userAId,
          fileUrl: "/uploads/resumes/nonexistent-test.pdf",
          extractedText: `
Aman Test
PROFESSIONAL EXPERIENCE
Software Engineering InternJune 2023 – August 2023
VerveGen Tech Pvt LtdDehradun, India
–Developed 15+ reusable React.js components using shared hooks
–Optimized frontend load performance with lazy loading and code splitting
TECHNICAL PROJECTS
Collabb - Real-Time Collaborative Code Editor | React.js, Node.js, Socket.io, Redis, GenAIGitHub | Live
https://github.com/amngairola/code-editor
https://collabb.vercel.app/
–Engineered delta-based real-time code synchronization
AutoDesk - Support Ticket Management System | Node.js, Express.js, MongoDB, ReactGitHub | Live
https://github.com/amngairola/autoDesk
https://audodesk.vercel.app/
–Implemented a MongoDB transactional outbox
Tracker.io - Gamified DSA Progress Tracker | MERN Stack, OAuth 2.0, JWTGitHub | Live
https://github.com/amngairola/Trackr.io
https://trackr-io.vercel.app/
–Engineered hybrid JWT authentication with Access/Refresh token rotation
          `.trim(),
        },
      });

      // Seed legacy misclassified/corrupted Experience records for User A
      await prisma.experience.createMany({
        data: [
          {
            userId: userAId,
            designation: "Software Engineering InternJune 2023",
            company: "August 2023",
            description: "Software Engineering InternJune 2023 – August 2023",
            startDate: new Date("2023-06-01T00:00:00.000Z"),
            endDate: new Date("2023-08-01T00:00:00.000Z"),
          },
          {
            userId: userAId,
            designation: "Collabb",
            company: "Real-Time Collaborative Code Editor",
            description:
              "Collabb - Real-Time Collaborative Code Editor | React.js, Node.js, Socket.io, Redis, GenAIGitHub | Live",
          },
          {
            userId: userAId,
            designation: "AutoDesk",
            company: "Support Ticket Management System",
            description:
              "AutoDesk - Support Ticket Management System | Node.js, Express.js, MongoDB, ReactGitHub | Live",
          },
          {
            userId: userAId,
            designation: "Tracker.io",
            company: "Gamified DSA Progress Tracker",
            description:
              "Tracker.io - Gamified DSA Progress Tracker | MERN Stack, OAuth 2.0, JWTGitHub | Live",
          },
          {
            userId: userAId,
            designation: "Frontend Developer",
            company: "Unrelated Manual Corp",
            description: "Manual employment record that must never be altered.",
          },
        ],
      });

      // Seed an unrelated Experience for User B to verify strict isolation
      await prisma.experience.create({
        data: {
          userId: userBId,
          designation: "Collabb",
          company: "Other Co",
          description: "Collabb - Real-Time Collaborative Code Editor",
        },
      });

      // Run repair #1 for User A
      const repair1 = await request(app).post("/api/profile/repair-classification").set(authA);
      expect(repair1.status).toBe(200);
      expect(repair1.body.report.before).toEqual({ experiences: 5, projects: 0 });
      expect(repair1.body.report.after).toEqual({ experiences: 2, projects: 3 });
      expect(repair1.body.report.movedToProjects).toBe(3);
      expect(repair1.body.report.repairedExperiences).toBe(1);

      const profileA = await request(app).get("/api/profile").set(authA);
      expect(profileA.body.experience).toHaveLength(2);
      const verveGen = profileA.body.experience.find(
        (e: { company: string }) => e.company === "VerveGen Tech Pvt Ltd",
      );
      expect(verveGen).toBeTruthy();
      expect(verveGen.designation).toBe("Software Engineering Intern");
      expect(verveGen.description).toContain("Developed 15+ reusable React.js components");

      expect(profileA.body.projects.map((p: { name: string }) => p.name)).toEqual([
        "AutoDesk",
        "Collabb",
        "Tracker.io",
      ]);
      const collabb = profileA.body.projects.find((p: { name: string }) => p.name === "Collabb");
      expect(collabb.githubUrl).toBe("https://github.com/amngairola/code-editor");
      expect(collabb.projectUrl).toBe("https://collabb.vercel.app/");
      const autodesk = profileA.body.projects.find((p: { name: string }) => p.name === "AutoDesk");
      expect(autodesk.githubUrl).toBe("https://github.com/amngairola/autoDesk");
      expect(autodesk.projectUrl).toBe("https://audodesk.vercel.app/");
      const tracker = profileA.body.projects.find((p: { name: string }) => p.name === "Tracker.io");
      expect(tracker.githubUrl).toBe("https://github.com/amngairola/Trackr.io");
      expect(tracker.projectUrl).toBe("https://trackr-io.vercel.app/");
      expect(tracker.technologies).toContain("MERN Stack");

      // User B must remain completely untouched
      const profileB = await request(app).get("/api/profile").set(authB);
      expect(profileB.body.experience).toHaveLength(1);
      expect(profileB.body.projects).toHaveLength(0);

      // Run repair #2 — strictly idempotent, zero duplicates
      const repair2 = await request(app).post("/api/profile/repair-classification").set(authA);
      expect(repair2.status).toBe(200);
      expect(repair2.body.report.movedToProjects).toBe(0);
      expect(repair2.body.report.repairedExperiences).toBe(0);
      expect(repair2.body.report.after).toEqual({ experiences: 2, projects: 3 });

      await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
    });

    it("replaces active resume in real PostgreSQL, deletes old file/row, and isolates other users", async () => {
      const storedFiles = new Set<string>();
      const deletedFiles: string[] = [];
      let seq = 0;

      const pgApp = createApp({
        tokenConfig: TOKEN_CONFIG,
        googleTokenVerifier: mockGoogleVerifier,
        resumeStorage: {
          async savePdf(userId) {
            seq += 1;
            const url = `/uploads/resumes/${userId}-pg-${seq}.pdf`;
            storedFiles.add(url);
            return url;
          },
          async deleteFile(fileUrl, ownerUserId) {
            if (ownerUserId && !fileUrl.startsWith(`/uploads/resumes/${ownerUserId}-`)) return;
            deletedFiles.push(fileUrl);
            storedFiles.delete(fileUrl);
          },
        },
      });

      const emailResA = `pg-res-a-${runTag}@example.com`;
      const emailResB = `pg-res-b-${runTag}@example.com`;

      const regA = await request(pgApp)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailResA, "Resume User A") });
      const regB = await request(pgApp)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailResB, "Resume User B") });
      const userAId = regA.body.user.id as string;
      const userBId = regB.body.user.id as string;
      const authA = { Authorization: `Bearer ${regA.body.accessToken as string}` };
      const authB = { Authorization: `Bearer ${regB.body.accessToken as string}` };

      try {
        const pdf1 = buildSampleResumePdf(["Resume User A", "Skills", "React, TypeScript"]);
        const pdf2 = buildSampleResumePdf(["Resume User A", "Skills", "React, Node.js, PostgreSQL"]);
        const pdfB = buildSampleResumePdf(["Resume User B", "Skills", "Python"]);

        const upA1 = await request(pgApp)
          .post("/api/profile/resume")
          .set(authA)
          .attach("resume", pdf1, { filename: "a1.pdf", contentType: "application/pdf" });
        const upB1 = await request(pgApp)
          .post("/api/profile/resume")
          .set(authB)
          .attach("resume", pdfB, { filename: "b1.pdf", contentType: "application/pdf" });
        expect(upA1.status).toBe(201);
        expect(upB1.status).toBe(201);

        const urlA1 = upA1.body.resume.fileUrl as string;
        const urlB1 = upB1.body.resume.fileUrl as string;

        const upA2 = await request(pgApp)
          .post("/api/profile/resume")
          .set(authA)
          .attach("resume", pdf2, { filename: "a2.pdf", contentType: "application/pdf" });
        expect(upA2.status).toBe(201);
        const urlA2 = upA2.body.resume.fileUrl as string;

        expect(await prisma.resume.count({ where: { userId: userAId } })).toBe(1);
        expect(await prisma.resume.count({ where: { userId: userBId } })).toBe(1);
        expect(deletedFiles).toEqual([urlA1]);
        expect(storedFiles.has(urlA1)).toBe(false);
        expect(storedFiles.has(urlA2)).toBe(true);
        expect(storedFiles.has(urlB1)).toBe(true);
      } finally {
        await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
      }
    });

    it("persists candidate preferences and Professional Links CRUD/reorder/isolation in real PostgreSQL", async () => {
      const app = makeApp();
      const emailLinkA = `pg-links-a-${runTag}@example.com`;
      const emailLinkB = `pg-links-b-${runTag}@example.com`;

      const regA = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailLinkA, "Link Alice") });
      const regB = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailLinkB, "Link Bob") });
      const userAId = regA.body.user.id as string;
      const userBId = regB.body.user.id as string;
      const authA = { Authorization: `Bearer ${regA.body.accessToken as string}` };
      const authB = { Authorization: `Bearer ${regB.body.accessToken as string}` };

      try {
        const prefRes = await request(app).put("/api/profile").set(authA).send({
          summary: "Full-stack builder",
          preferredRoles: ["SDE", "Backend Engineer"],
          location: "Bengaluru / Remote",
          availability: "Immediate",
        });
        expect(prefRes.status).toBe(200);
        expect(prefRes.body.profile.preferredRoles).toEqual(["SDE", "Backend Engineer"]);

        // Reject unsafe javascript: URL
        const unsafe = await request(app).post("/api/profile/links").set(authA).send({
          label: "Bad",
          url: "javascript:alert(1)",
          category: "CUSTOM",
        });
        expect(unsafe.status).toBe(400);

        const l1 = await request(app).post("/api/profile/links").set(authA).send({
          label: "Resume",
          url: "https://resume.example/a",
          category: "RESUME",
          isActive: true,
        });
        const l2 = await request(app).post("/api/profile/links").set(authA).send({
          label: "GitHub",
          url: "https://github.com/alice",
          category: "GITHUB",
          isActive: true,
        });
        expect(l1.status).toBe(201);
        expect(l2.status).toBe(201);

        // Cross-user isolation
        expect(
          (await request(app).delete(`/api/profile/links/${l1.body.link.id}`).set(authB)).status,
        ).toBe(404);
        expect(
          (
            await request(app)
              .put(`/api/profile/links/${l1.body.link.id}`)
              .set(authB)
              .send({ label: "Hijack" })
          ).status,
        ).toBe(404);

        // Reorder
        const reordered = await request(app)
          .patch("/api/profile/links/reorder")
          .set(authA)
          .send({ orderedIds: [l2.body.link.id, l1.body.link.id] });
        expect(reordered.status).toBe(200);
        expect(reordered.body.links.map((l: { id: string }) => l.id)).toEqual([
          l2.body.link.id,
          l1.body.link.id,
        ]);

        // Toggle inactive & delete
        const toggled = await request(app)
          .put(`/api/profile/links/${l2.body.link.id}`)
          .set(authA)
          .send({ isActive: false });
        expect(toggled.status).toBe(200);
        expect(toggled.body.link.isActive).toBe(false);

        const profileA = await request(app).get("/api/profile").set(authA);
        expect(profileA.body.links).toHaveLength(2);
        expect(profileA.body.profile.location).toBe("Bengaluru / Remote");

        expect(
          (await request(app).delete(`/api/profile/links/${l1.body.link.id}`).set(authA)).status,
        ).toBe(204);
        expect((await prisma.professionalLink.count({ where: { userId: userAId } }))).toBe(1);
      } finally {
        await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
      }
    });

    it("persists PublicProfile, slug redirects, duplicate protection, opt-in privacy, and unpublish in real PostgreSQL", async () => {
      const app = makeApp();
      const emailPubA = `pg-pub-a-${runTag}@example.com`;
      const emailPubB = `pg-pub-b-${runTag}@example.com`;
      const slugOne = `pg-alice-${runTag.replace(/[^a-z0-9]/gi, "").toLowerCase()}`;
      const slugTwo = `pg-alice-new-${runTag.replace(/[^a-z0-9]/gi, "").toLowerCase()}`;

      const regA = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailPubA, "Portfolio Alice") });
      const regB = await request(app)
        .post("/api/auth/google")
        .send({ idToken: googleTokenFor(emailPubB, "Portfolio Bob") });
      const userAId = regA.body.user.id as string;
      const userBId = regB.body.user.id as string;
      const authA = { Authorization: `Bearer ${regA.body.accessToken as string}` };
      const authB = { Authorization: `Bearer ${regB.body.accessToken as string}` };

      try {
        const proj = (
          await request(app).post("/api/profile/projects").set(authA).send({
            name: "Mitra Portfolio",
            description: "Real DB project",
            technologies: ["Next.js", "PostgreSQL"],
            githubUrl: "https://github.com/alice/mitra",
            projectUrl: "https://mitra.example.com",
          })
        ).body.project.id as string;

        const save1 = await request(app)
          .put("/api/public-profile/me")
          .set(authA)
          .send({
            slug: slugOne,
            headline: "Backend & Systems Engineer",
            featuredProjectIds: [proj],
            visibleSections: {
              profileImage: false,
              name: true,
              headline: true,
              about: false,
              location: false,
              skills: false,
              education: false,
              experience: false,
              projects: true,
              projectLinks: true,
              professionalLinks: false,
              resumeLink: false,
              introVideo: false,
              walkthroughVideos: false,
              contactEmail: false,
            },
          });
        expect(save1.status).toBe(200);
        expect(save1.body.settings.isPublished).toBe(false);
        expect((await request(app).get(`/api/public-profile/${slugOne}`)).status).toBe(404);

        // Publish & verify unauthenticated access strips private email and DB IDs
        expect((await request(app).post("/api/public-profile/publish").set(authA)).status).toBe(200);
        const pubRes = await request(app).get(`/api/public-profile/${slugOne}`);
        expect(pubRes.status).toBe(200);
        expect(pubRes.body.portfolio.projects).toHaveLength(1);
        expect(pubRes.body.portfolio.projects[0].featured).toBe(true);
        expect(JSON.stringify(pubRes.body)).not.toContain(emailPubA);
        expect(JSON.stringify(pubRes.body)).not.toContain(userAId);
        expect(JSON.stringify(pubRes.body)).not.toContain('"id":');

        // Bob cannot steal Alice's slug
        expect(
          (await request(app).put("/api/public-profile/me").set(authB).send({ slug: slugOne }))
            .status,
        ).toBe(409);

        // Alice renames slug -> old slug redirects to new slug
        expect(
          (await request(app).put("/api/public-profile/me").set(authA).send({ slug: slugTwo }))
            .status,
        ).toBe(200);
        const redirRes = await request(app).get(`/api/public-profile/${slugOne}`);
        expect(redirRes.status).toBe(200);
        expect(redirRes.body.redirectTo).toBe(slugTwo);

        // Unpublish hides both active and redirected slug
        expect((await request(app).post("/api/public-profile/unpublish").set(authA)).status).toBe(
          200,
        );
        expect((await request(app).get(`/api/public-profile/${slugTwo}`)).status).toBe(404);
        expect((await request(app).get(`/api/public-profile/${slugOne}`)).status).toBe(404);
      } finally {
        await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
      }
    });
  },
);
