import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { extractOfficialDomain } from "../src/modules/contacts/contacts.service.js";
import type { GmailOAuthAdapter, GmailOAuthConfig } from "../src/modules/gmail/gmail.service.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import type { PublicUrlFetcher } from "../src/utils/urlSafety.js";
import { createInMemoryStores, createTestUserAuth } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "mitraa-upgrade-test-access-secret-32c",
  refreshSecret: "mitraa-upgrade-test-refresh-secret-32c",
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

function makeGmailAdapter(overrides: Partial<GmailOAuthAdapter> = {}): GmailOAuthAdapter {
  return {
    buildAuthorizationUrl: (state) =>
      `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(GMAIL_CONFIG.redirectUri)}&state=${encodeURIComponent(state)}`,
    async exchangeCode() {
      return {
        gmailEmail: "sender@gmail.com",
        accessToken: "mock-access",
        refreshToken: "mock-refresh",
        scope:
          "https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send",
        expiresAt: new Date(Date.now() + 3600_000),
      };
    },
    async refreshAccessToken() {
      return {
        accessToken: "mock-access-refreshed",
        refreshToken: "mock-refresh",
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
    ...overrides,
  };
}

describe("Mitraa Production SaaS Upgrade", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  async function registerAndAuth(_app: ReturnType<typeof createApp>, email: string, name: string) {
    const res = await createTestUserAuth(stores, TOKEN_CONFIG, email, name);
    return {
      userId: res.userId,
      auth: res.auth,
    };
  }

  it("returns lightweight /api/health without blocking on database queries", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      gmailRepository: stores.gmailRepository,
      tokenConfig: TOKEN_CONFIG,
    });

    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("mitraa-api");
    expect(res.body.database.status).toBe("skipped");
  });

  it("persists free portfolio templates/theme and gates Pro/Business templates server-side", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      gmailRepository: stores.gmailRepository,
      tokenConfig: TOKEN_CONFIG,
    });

    const user = await registerAndAuth(app, "tpl@example.com", "Template User");

    // Free template works
    const saveFree = await request(app).put("/api/public-profile/me").set(user.auth).send({
      slug: "template-user",
      templateId: "profile-card",
      theme: "navy",
      headline: "Engineer",
    });
    expect(saveFree.status).toBe(200);
    expect(saveFree.body.settings.templateId).toBe("profile-card");
    expect(saveFree.body.settings.theme).toBe("navy");

    // Pro & Business templates rejected cleanly for FREE plan
    const savePro = await request(app).put("/api/public-profile/me").set(user.auth).send({
      slug: "template-user",
      templateId: "product-cards",
    });
    expect(savePro.status).toBe(403);
    expect(savePro.body.error.code).toBe("TEMPLATE_UPGRADE_REQUIRED");

    const saveBiz = await request(app).put("/api/public-profile/me").set(user.auth).send({
      slug: "template-user",
      templateId: "bento",
    });
    expect(saveBiz.status).toBe(403);

    // Public read exposes selected template & theme
    await request(app).post("/api/public-profile/publish").set(user.auth);
    const pubRes = await request(app).get("/api/public-profile/template-user");
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.portfolio.templateId).toBe("profile-card");
    expect(pubRes.body.portfolio.theme).toBe("navy");
  });

  it("discovers only published public company contacts, rejects job boards, never fabricates emails", async () => {
    expect(extractOfficialDomain(undefined, "https://boards.greenhouse.io/acme/jobs/123")).toBeNull();
    expect(extractOfficialDomain(undefined, "https://www.linkedin.com/jobs/view/123")).toBeNull();
    expect(extractOfficialDomain("acme.io", undefined)).toBe("acme.io");

    const mockFetcher: PublicUrlFetcher = async (url) => {
      if (url.includes("acme.io/careers")) {
        return {
          finalUrl: "https://acme.io/careers",
          html: `<html><body>
            <a href="mailto:talent@acme.io">Talent Team</a>
            <a href="mailto:noreply@acme.io">No Reply</a>
            <p>Questions? Reach recruiting@acme.io or support@other.org</p>
          </body></html>`,
        };
      }
      if (url.includes("emptycorp.io")) {
        return { finalUrl: url, html: "<html><body><p>No emails listed here.</p></body></html>" };
      }
      throw new Error("404");
    };

    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      gmailRepository: stores.gmailRepository,
      urlFetcher: mockFetcher,
      tokenConfig: TOKEN_CONFIG,
    });

    const user = await registerAndAuth(app, "disc@example.com", "Disc User");

    const found = await request(app).post("/api/contacts/discover").set(user.auth).send({
      company: "Acme Corp",
      domain: "acme.io",
    });
    expect(found.status).toBe(200);
    expect(found.body.domain).toBe("acme.io");
    const emails = found.body.contacts.map((c: { email: string }) => c.email).sort();
    expect(emails).toEqual(["recruiting@acme.io", "talent@acme.io"]);
    for (const contact of found.body.contacts) {
      expect(["DISCOVERED", "UNVERIFIED"]).toContain(contact.verificationStatus);
      expect(contact.verificationStatus).not.toBe("VERIFIED");
      expect(contact.sourceUrl).toBe("https://acme.io/careers");
    }

    // Deduplication on repeat call
    await request(app).post("/api/contacts/discover").set(user.auth).send({
      company: "Acme Corp",
      domain: "acme.io",
    });
    const listRes = await request(app).get("/api/contacts?company=Acme").set(user.auth);
    expect(listRes.body.contacts).toHaveLength(2);

    // Honest empty fallback when nothing is published — zero fabricated emails
    const emptyRes = await request(app).post("/api/contacts/discover").set(user.auth).send({
      company: "EmptyCorp",
      domain: "emptycorp.io",
    });
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.contacts).toEqual([]);
    expect(emptyRes.body.message).toContain("No publicly listed contacts found");
  });

  it("tracks job emailStatus separately from application status, links draft/sent logs, and blocks failures/duplicates", async () => {
    let shouldFailSend = false;
    let sendCalls = 0;

    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: GMAIL_CONFIG,
      gmailOAuthAdapter: makeGmailAdapter({
        async sendMessage() {
          sendCalls += 1;
          if (shouldFailSend) throw new Error("Gmail outage");
          return { messageId: `msg-${sendCalls}`, threadId: "t1" };
        },
      }),
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await registerAndAuth(app, "alice-job@example.com", "Alice");
    const bob = await registerAndAuth(app, "bob-job@example.com", "Bob");

    // Connect Alice's Gmail via connect -> callback
    const connect = await request(app).get("/api/gmail/connect").set(alice.auth);
    const state = new URL(connect.body.authorizationUrl as string).searchParams.get("state")!;
    await request(app).get(`/api/gmail/callback?code=ok&state=${encodeURIComponent(state)}`);

    const job = (
      await request(app).post("/api/jobs").set(alice.auth).send({
        company: "Stripe",
        role: "Backend Engineer",
        description: "Payments APIs",
        status: "SAVED",
      })
    ).body.job;
    expect(job.emailStatus).toBe("NOT_SENT");

    // Cross-user jobId rejected
    expect(
      (
        await request(app).post("/api/gmail/drafts").set(bob.auth).send({
          to: "hr@example.com",
          subject: "Hi",
          body: "Test",
          jobId: job.id,
        })
      ).status,
    ).toBe(404); // Cross-user jobId rejected immediately before Gmail check

    // Draft updates emailStatus to DRAFT while keeping Job.status as SAVED
    const draft = await request(app).post("/api/gmail/drafts").set(alice.auth).send({
      to: "talent@stripe.example",
      cc: ["manager@stripe.example"],
      subject: "Backend Engineer Draft",
      body: "Hello team",
      jobId: job.id,
    });
    expect(draft.status).toBe(201);

    const afterDraft = (await request(app).get(`/api/jobs/${job.id}`).set(alice.auth)).body.job;
    expect(afterDraft.status).toBe("SAVED");
    expect(afterDraft.emailStatus).toBe("DRAFT");
    expect(afterDraft.emailDraftCount).toBe(1);

    // Failed send must NOT mark job SENT
    shouldFailSend = true;
    const failedSend = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "talent@stripe.example",
      subject: "Backend Engineer",
      body: "Hello team",
      jobId: job.id,
      idempotencyKey: "send-fail-key-001",
    });
    expect(failedSend.status).toBe(500);
    const afterFail = (await request(app).get(`/api/jobs/${job.id}`).set(alice.auth)).body.job;
    expect(afterFail.emailStatus).toBe("DRAFT");

    // Successful send marks emailStatus SENT while preserving Job.status = SAVED
    shouldFailSend = false;
    const send1 = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "talent@stripe.example",
      cc: ["lead@stripe.example"],
      bcc: ["copy@me.example"],
      subject: "Backend Engineer",
      body: "Hello team",
      jobId: job.id,
      idempotencyKey: "send-ok-key-0001",
    });
    expect(send1.status).toBe(200);
    const send2 = await request(app).post("/api/gmail/send").set(alice.auth).send({
      to: "talent@stripe.example",
      subject: "Backend Engineer",
      body: "Hello team",
      jobId: job.id,
      idempotencyKey: "send-ok-key-0001",
    });
    expect(send2.status).toBe(200);
    expect(send2.body.deduplicated).toBe(true);
    expect(sendCalls).toBe(2); // 1 failed + 1 succeeded; duplicate blocked!

    const afterSend = (await request(app).get(`/api/jobs/${job.id}`).set(alice.auth)).body.job;
    expect(afterSend.status).toBe("SAVED");
    expect(afterSend.emailStatus).toBe("SENT");
    expect(afterSend.emailSentCount).toBe(1);

    const jobLogs = await request(app).get(`/api/gmail/logs?jobId=${job.id}`).set(alice.auth);
    expect(jobLogs.status).toBe(200);
    expect(jobLogs.body.logs).toHaveLength(2);
    expect(jobLogs.body.logs[0].cc).toEqual(["lead@stripe.example"]);

    // WITHDRAWN status supported
    const withdrawn = await request(app)
      .patch(`/api/jobs/${job.id}/status`)
      .set(alice.auth)
      .send({ status: "WITHDRAWN" });
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.job.status).toBe("WITHDRAWN");
  });

  it("isolates guest demo mode per session, gates permanent mutations, and restricts reset strictly to guest workspaces", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      gmailRepository: stores.gmailRepository,
      gmailOAuthConfig: GMAIL_CONFIG,
      gmailOAuthAdapter: makeGmailAdapter(),
      tokenConfig: TOKEN_CONFIG,
    });

    const realUser = await registerAndAuth(app, "real@example.com", "Real User");
    await request(app).post("/api/jobs").set(realUser.auth).send({
      company: "Private Real Corp",
      role: "Secret Role",
      description: "Must never appear in demo or guest mode",
    });

    // Public read-only guest endpoint never contains real user records
    const guestRes = await request(app).get("/api/demo/guest");
    expect(guestRes.status).toBe(200);
    expect(guestRes.body.isDemo).toBe(true);
    expect(guestRes.body.jobs.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(guestRes.body)).not.toContain("Private Real Corp");
    expect(JSON.stringify(guestRes.body)).not.toContain("real@example.com");

    // Normal user cannot call /api/demo/reset
    expect((await request(app).post("/api/demo/reset").set(realUser.auth)).status).toBe(403);

    // Guest login creates unique isolated guest sessions
    const demoLogin1 = await request(app).post("/api/auth/guest");
    const demoLogin2 = await request(app).post("/api/demo/login");
    expect(demoLogin1.status).toBe(200);
    expect(demoLogin2.status).toBe(200);
    expect(demoLogin1.body.user.isDemo).toBe(true);
    expect(demoLogin1.body.user.isGuest).toBe(true);
    expect(demoLogin1.body.user.id).not.toBe(demoLogin2.body.user.id);
    const demoAuth = { Authorization: `Bearer ${demoLogin1.body.accessToken as string}` };

    const demoJobs = await request(app).get("/api/jobs").set(demoAuth);
    expect(demoJobs.status).toBe(200);
    expect(JSON.stringify(demoJobs.body)).not.toContain("Private Real Corp");
    expect(demoJobs.body.jobs.length).toBeGreaterThanOrEqual(8);

    // Guest account CANNOT connect Gmail, draft/send real emails, or persist permanent records
    expect((await request(app).get("/api/gmail/connect").set(demoAuth)).status).toBe(403);
    expect(
      (
        await request(app).post("/api/gmail/drafts").set(demoAuth).send({
          to: "x@example.com",
          subject: "S",
          body: "B",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app).post("/api/jobs").set(demoAuth).send({
          company: "Should Not Persist",
          role: "Role",
          description: "Guest writes require permanent Google account",
        })
      ).status,
    ).toBe(403);

    // Demo reset restores sample data without touching real user
    expect((await request(app).post("/api/demo/reset").set(demoAuth)).status).toBe(200);
    expect((await request(app).get("/api/jobs").set(demoAuth)).body.jobs.length).toBeGreaterThanOrEqual(
      8,
    );
    expect((await request(app).get("/api/jobs").set(realUser.auth)).body.jobs).toHaveLength(1);
  });
});
