import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUEST_UPGRADE_PROMPT_MESSAGE } from "@applyflow/shared";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/appError.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import type { GoogleTokenVerifier } from "../src/utils/googleAuth.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "overhaul-test-access-secret-minimum-32-chars",
  refreshSecret: "overhaul-test-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
  guestSessionTtl: "24h",
};

function extractRefreshCookie(setCookieHeader: string[] | string | undefined): string | null {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const match = list.find((c) => c.startsWith("applyflow_refresh_token="));
  if (!match) return null;
  return match.split(";")[0]?.split("=")[1] ?? null;
}

describe("Mitraa Complete Authentication Overhaul — Google OAuth & Guest Mode", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  const makeVerifier = (): GoogleTokenVerifier => async (idToken) => {
    if (idToken === "new-google-user") {
      return {
        googleId: "g-sub-new-001",
        email: "alex.founder@example.com",
        name: "Alex Founder",
        emailVerified: true,
        avatarUrl: "https://lh3.googleusercontent.com/a/founder",
      };
    }
    if (idToken === "race-google-user") {
      return {
        googleId: "g-sub-race-002",
        email: "race.user@example.com",
        name: "Race User",
        emailVerified: true,
      };
    }
    if (idToken === "timeout-google-user") {
      throw new AppError(
        504,
        "GOOGLE_VERIFICATION_TIMEOUT",
        "Google identity verification timed out. Please try again.",
      );
    }
    throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  };

  it("handles first-time Google signup, existing login, concurrent OAuth callback race, and timeout errors safely", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      publicProfileRepository: stores.publicProfileRepository,
      googleTokenVerifier: makeVerifier(),
      tokenConfig: TOKEN_CONFIG,
    });

    // 1. Removed manual email/password routes return 404
    expect((await request(app).post("/api/auth/register").send({})).status).toBe(404);
    expect((await request(app).post("/api/auth/login").send({})).status).toBe(404);

    // 2. First-time signup creates permanent user & rotates refresh cookie
    const signup = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "new-google-user" });
    expect(signup.status).toBe(200);
    expect(signup.body.user.authProvider).toBe("GOOGLE");
    expect(signup.body.user.isGuest).toBe(false);
    expect(stores.users).toHaveLength(1);

    // 3. Returning login reuses existing account without creating duplicate
    const login2 = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "new-google-user" });
    expect(login2.status).toBe(200);
    expect(login2.body.user.id).toBe(signup.body.user.id);
    expect(stores.users).toHaveLength(1);

    // 4. Simultaneous concurrent first-time signup race resolves cleanly to a single user
    const [raceA, raceB] = await Promise.all([
      request(app).post("/api/auth/google").send({ idToken: "race-google-user" }),
      request(app).post("/api/auth/google").send({ idToken: "race-google-user" }),
    ]);
    expect(raceA.status).toBe(200);
    expect(raceB.status).toBe(200);
    expect(raceA.body.user.id).toBe(raceB.body.user.id);
    expect(stores.users).toHaveLength(2);

    // 5. Slow / timed-out Google verification surfaces safe 504 error
    const timeoutRes = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "timeout-google-user" });
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.body.error.code).toBe("GOOGLE_VERIFICATION_TIMEOUT");

    // 6. Legacy EMAIL account linking clears passwordHash, keeps permanent data intact, and avoids duplicates
    const legacy = await stores.authRepository.createUser({
      name: "Legacy User",
      email: "legacy.link@example.com",
      passwordHash: "$2b$12$oldhash",
      authProvider: "EMAIL",
    });
    await stores.jobsRepository.create(legacy.id, {
      company: "Legacy Corp",
      role: "Staff Engineer",
      description: "Saved before Google migration",
      sourceType: "MANUAL",
      status: "SAVED",
    });
    const linkVerifier: GoogleTokenVerifier = async () => ({
      googleId: "g-sub-legacy-999",
      email: "legacy.link@example.com",
      name: "Legacy User",
      emailVerified: true,
    });
    const linkApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      publicProfileRepository: stores.publicProfileRepository,
      googleTokenVerifier: linkVerifier,
      tokenConfig: TOKEN_CONFIG,
    });
    const linked = await request(linkApp)
      .post("/api/auth/google")
      .send({ idToken: "anything-valid-for-stub" });
    expect(linked.status).toBe(200);
    expect(linked.body.user.id).toBe(legacy.id);
    expect(linked.body.user.authProvider).toBe("GOOGLE");
    expect(stores.users.find((u) => u.id === legacy.id)?.passwordHash).toBeNull();
    const keptJobs = await request(linkApp)
      .get("/api/jobs")
      .set("Authorization", `Bearer ${linked.body.accessToken as string}`);
    expect(keptJobs.body.jobs).toHaveLength(1);
    expect(keptJobs.body.jobs[0].company).toBe("Legacy Corp");
  });

  it("cleans up expired guest rows safely without touching permanent users or breaking auth when cleanup fails", async () => {
    const failingCleanupApp = createApp({
      authRepository: {
        ...stores.authRepository,
        async cleanupExpiredGuests() {
          throw new Error("Transient cleanup error");
        },
      },
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      publicProfileRepository: stores.publicProfileRepository,
      tokenConfig: TOKEN_CONFIG,
    });

    const perm = await stores.authRepository.createUser({
      name: "Permanent Google",
      email: "perm.keep@example.com",
      passwordHash: null,
      authProvider: "GOOGLE",
      googleId: "g-sub-keep",
      isDemo: false,
    });

    // Even if background cleanup rejects, guest login still succeeds cleanly
    const guestRes = await request(failingCleanupApp).post("/api/auth/guest");
    expect(guestRes.status).toBe(200);

    // Expire guest manually and trigger cleanup via repository
    const guestRow = stores.users.find((u) => u.id === guestRes.body.user.id)!;
    guestRow.createdAt = new Date(Date.now() - 48 * 3_600_000);
    const removed = await stores.authRepository.cleanupExpiredGuests!(
      new Date(Date.now() - 24 * 3_600_000),
    );
    expect(removed).toBe(1);
    expect(stores.users.some((u) => u.id === guestRow.id)).toBe(false);
    expect(stores.users.some((u) => u.id === perm.id)).toBe(true);
  });

  it("provisions unique isolated guest sessions with rich sample data, enforces expiration, and isolates permanent users", async () => {
    const consoleInfoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        publicProfileRepository: stores.publicProfileRepository,
        googleTokenVerifier: makeVerifier(),
        tokenConfig: TOKEN_CONFIG,
      });

      // Create a permanent Google user with private data
      const googleRes = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "new-google-user" });
      const googleAuth = { Authorization: `Bearer ${googleRes.body.accessToken as string}` };
      const privateJob = await request(app).post("/api/jobs").set(googleAuth).send({
        company: "UltraSecret Startup",
        role: "Founding Staff Engineer",
        description: "Strictly private permanent user data",
      });
      expect(privateJob.status).toBe(201);
      const privateJobId = privateJob.body.job.id as string;

      // Two independent guest sessions have completely distinct user IDs & cookies
      const [guest1, guest2] = await Promise.all([
        request(app).post("/api/auth/guest"),
        request(app).post("/api/auth/guest"),
      ]);
      expect(guest1.status).toBe(200);
      expect(guest2.status).toBe(200);
      expect(guest1.body.user.id).not.toBe(guest2.body.user.id);
      expect(guest1.body.user.isGuest).toBe(true);
      expect(guest1.body.user.authProvider).toBe("GUEST");
      expect(guest1.body.user.guestExpiresAt).toBeTruthy();

      const guest1Auth = { Authorization: `Bearer ${guest1.body.accessToken as string}` };
      const guest1Cookie = extractRefreshCookie(guest1.headers["set-cookie"]);
      expect(guest1Cookie).toBeTruthy();

      // Returning guest refresh maintains guest status & isolated identity
      const refreshedGuest = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${guest1Cookie}`);
      expect(refreshedGuest.status).toBe(200);
      expect(refreshedGuest.body.user.id).toBe(guest1.body.user.id);
      expect(refreshedGuest.body.user.isGuest).toBe(true);

      // Guest workspace is richly populated and NEVER leaks permanent user's records
      const guestJobs = await request(app).get("/api/jobs").set(guest1Auth);
      expect(guestJobs.status).toBe(200);
      expect(guestJobs.body.jobs.length).toBeGreaterThanOrEqual(8);
      expect(JSON.stringify(guestJobs.body)).not.toContain("UltraSecret Startup");

      const guestReferrals = await request(app).get("/api/referrals").set(guest1Auth);
      expect(guestReferrals.status).toBe(200);
      expect(guestReferrals.body.referrals.length).toBeGreaterThanOrEqual(5);

      const guestProfile = await request(app).get("/api/profile").set(guest1Auth);
      expect(guestProfile.status).toBe(200);
      expect(guestProfile.body.skills.length).toBeGreaterThanOrEqual(8);
      expect(guestProfile.body.projects.length).toBeGreaterThanOrEqual(2);
      expect(guestProfile.body.experience.length).toBeGreaterThanOrEqual(1);

      const guestLogs = await request(app).get("/api/gmail/logs").set(guest1Auth);
      expect(guestLogs.status).toBe(200);
      expect(guestLogs.body.logs.length).toBeGreaterThanOrEqual(4);

      // Guest cannot read another user's private job by ID
      expect((await request(app).get(`/api/jobs/${privateJobId}`).set(guest1Auth)).status).toBe(
        404,
      );

      // Restricted mutations return 403 GUEST_UPGRADE_REQUIRED with exact prompt
      const restrictedCalls = [
        request(app).post("/api/jobs").set(guest1Auth).send({
          company: "Test Co",
          role: "SWE",
          description: "Desc",
        }),
        request(app).put("/api/profile").set(guest1Auth).send({ summary: "Mutated" }),
        request(app).post("/api/referrals").set(guest1Auth).send({
          name: "New Ref",
          company: "Test Co",
        }),
        request(app).post("/api/outreach/generate").set(guest1Auth).send({
          channel: "email",
          companyName: "Linear Labs",
        }),
        request(app).post("/api/public-profile/publish").set(guest1Auth),
        request(app).post("/api/contacts/discover").set(guest1Auth).send({
          company: "Linear Labs",
        }),
        request(app).post("/api/composio/connect").set(guest1Auth).send({
          toolkit: "github",
        }),
      ];
      const results = await Promise.all(restrictedCalls);
      for (const r of results) {
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe("GUEST_UPGRADE_REQUIRED");
        expect(r.body.error.message).toBe(GUEST_UPGRADE_PROMPT_MESSAGE);
      }

      // Expired guest session rejected cleanly on both middleware & refresh
      const guestRecord = stores.users.find((u) => u.id === guest1.body.user.id)!;
      guestRecord.createdAt = new Date(Date.now() - 48 * 3_600_000);

      const expiredAccessToken = jwt.sign(
        {
          sub: guestRecord.id,
          email: guestRecord.email,
          type: "access",
          isGuest: true,
          guestExpiresAt: Date.now() - 1000,
        },
        TOKEN_CONFIG.accessSecret,
        { expiresIn: "15m" },
      );
      const expiredApiCall = await request(app)
        .get("/api/jobs")
        .set("Authorization", `Bearer ${expiredAccessToken}`);
      expect(expiredApiCall.status).toBe(401);
      expect(expiredApiCall.body.error.code).toBe("GUEST_SESSION_EXPIRED");

      const refreshedCookie = extractRefreshCookie(refreshedGuest.headers["set-cookie"]);
      const expiredRefresh = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", `applyflow_refresh_token=${refreshedCookie}`);
      expect(expiredRefresh.status).toBe(401);
      expect(expiredRefresh.body.error.code).toBe("GUEST_SESSION_EXPIRED");

      // Guest-to-Google conversion leaves permanent user data untouched and creates no leakage
      const convertRes = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "new-google-user" });
      expect(convertRes.status).toBe(200);
      expect(convertRes.body.user.id).toBe(googleRes.body.user.id);
      const permanentJobs = await request(app)
        .get("/api/jobs")
        .set("Authorization", `Bearer ${convertRes.body.accessToken as string}`);
      expect(permanentJobs.body.jobs).toHaveLength(1);
      expect(permanentJobs.body.jobs[0].company).toBe("UltraSecret Startup");
    } finally {
      consoleInfoSpy.mockRestore();
    }
  });
});
