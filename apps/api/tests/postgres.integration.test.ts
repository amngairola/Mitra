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
      throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
    };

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

      // Register Alice & Bob
      const regA = await request(app).post("/api/auth/register").send({
        name: "Postgres Alice",
        email: emailA,
        password: "StrongPassword123",
      });
      expect(regA.status).toBe(201);
      const userAId = regA.body.user.id as string;

      // Duplicate email registration rejected (409)
      const dupReg = await request(app).post("/api/auth/register").send({
        name: "Duplicate Alice",
        email: emailA,
        password: "StrongPassword123",
      });
      expect(dupReg.status).toBe(409);

      // Login with wrong password fails; valid login succeeds
      const badLogin = await request(app).post("/api/auth/login").send({
        email: emailA,
        password: "WrongPassword123",
      });
      expect(badLogin.status).toBe(401);

      const goodLogin = await request(app).post("/api/auth/login").send({
        email: emailA,
        password: "StrongPassword123",
      });
      expect(goodLogin.status).toBe(200);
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

      // Fresh login -> single rotation -> logout revokes token
      const login2 = await request(app).post("/api/auth/login").send({
        email: emailA,
        password: "StrongPassword123",
      });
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

      // Must NOT silently link to existing password account (Alice)
      const silentLink = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "pg-collision-with-alice" });
      expect(silentLink.status).toBe(409);

      // Register Bob for isolation checks
      const regB = await request(app).post("/api/auth/register").send({
        name: "Postgres Bob",
        email: emailB,
        password: "StrongPassword123",
      });
      expect(regB.status).toBe(201);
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

      const loginA = await request(app).post("/api/auth/login").send({
        email: emailA,
        password: "StrongPassword123",
      });
      const loginB = await request(app).post("/api/auth/login").send({
        email: emailB,
        password: "StrongPassword123",
      });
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

      const loginA = await request(restartedApp).post("/api/auth/login").send({
        email: emailA,
        password: "StrongPassword123",
      });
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
      const regC = await request(restartedApp).post("/api/auth/register").send({
        name: "Cascade User",
        email: cascadeEmail,
        password: "StrongPassword123",
      });
      expect(regC.status).toBe(201);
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
      const regG = await request(restartedApp).post("/api/auth/register").send({
        name: "Gmail Cascade User",
        email: gmailEmail,
        password: "StrongPassword123",
      });
      expect(regG.status).toBe(201);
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

    it("Stabilization regression (real PostgreSQL): safe 401 login, resume Projects vs Experience separation, deduplication, profile update persistence, and Gmail logs", async () => {
      const app = makeApp();
      const stabEmail = `pg-stab-${runTag}@example.com`;

      const reg = await request(app).post("/api/auth/register").send({
        name: "Stab User",
        email: stabEmail,
        password: "StrongPassword123",
      });
      expect(reg.status).toBe(201);
      const auth = { Authorization: `Bearer ${reg.body.accessToken as string}` };

      // Consistent 401 message for nonexistent email and wrong password
      const badUnknown = await request(app).post("/api/auth/login").send({
        email: `nonexistent-${runTag}@example.com`,
        password: "StrongPassword123",
      });
      const badPass = await request(app).post("/api/auth/login").send({
        email: stabEmail,
        password: "WrongPassword123",
      });
      expect(badUnknown.status).toBe(401);
      expect(badPass.status).toBe(401);
      expect(badUnknown.body.error.message).toBe("Invalid email or password.");
      expect(badPass.body.error.message).toBe("Invalid email or password.");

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
  },
);
