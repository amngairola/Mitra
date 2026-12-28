import fs from "node:fs";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/appError.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { assertSafePublicUrl, createSafePublicUrlFetcher } from "../src/utils/urlSafety.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TEST_TOKEN_CONFIG: TokenConfig = {
  accessSecret: "phase4-access-secret-minimum-32-chars-ok",
  refreshSecret: "phase4-refresh-secret-minimum-32-chars-ok",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

// Minimal valid PNG buffer (magic header + padding > 12 bytes)
const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe("ApplyFlow Phase 4 — Jobs, Referrals, Extraction & Security", () => {
  let stores: ReturnType<typeof createInMemoryStores>;
  let app: ReturnType<typeof createApp>;
  let seenTempFiles: string[];
  let shouldThrowOcr: boolean;
  let ocrTextToReturn: string;
  let mockUrlHtml: string;
  let mockUrlError: AppError | null;

  beforeEach(() => {
    stores = createInMemoryStores();
    seenTempFiles = [];
    shouldThrowOcr = false;
    ocrTextToReturn = [
      "Senior Frontend Engineer at Vercel",
      "Location: Remote",
      "Full-time",
      "Salary: $150k - $180k",
      "Build developer tooling with Next.js and TypeScript.",
    ].join("\n");
    mockUrlHtml = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@type": "JobPosting",
              "title": "Staff Backend Engineer",
              "hiringOrganization": { "name": "Linear" },
              "jobLocation": { "address": { "addressLocality": "San Francisco", "addressRegion": "CA", "addressCountry": "US" } },
              "employmentType": "FULL_TIME",
              "description": "<p>Build fast sync engines with Node.js and PostgreSQL.</p>"
            }
          </script>
        </head>
        <body><main>Staff Backend Engineer</main></body>
      </html>
    `;
    mockUrlError = null;

    app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      tokenConfig: TEST_TOKEN_CONFIG,
      ocrEngine: async (tempFilePath) => {
        seenTempFiles.push(tempFilePath);
        // Temp file must exist during OCR execution
        expect(fs.existsSync(tempFilePath)).toBe(true);
        if (shouldThrowOcr) {
          throw new Error("Simulated Tesseract failure");
        }
        return ocrTextToReturn;
      },
      urlFetcher: async (url) => {
        // Run real SSRF validation in the test fetcher too
        await assertSafePublicUrl(url, async (hostname) => {
          if (hostname === "internal.test") return [{ address: "10.0.0.5" }];
          if (hostname === "rebind.test") return [{ address: "169.254.169.254" }];
          return [{ address: "93.184.216.34" }];
        });
        if (mockUrlError) throw mockUrlError;
        return { html: mockUrlHtml, finalUrl: url };
      },
    });
  });

  async function registerUser(email: string, name: string) {
    const res = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    return {
      user: res.body.user as { id: string; email: string },
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  describe("Jobs API & Extraction", () => {
    it("creates a job manually, ignores client userId, and supports update/status/delete", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const created = await request(app)
        .post("/api/jobs")
        .set(alice.auth)
        .send({
          userId: "attacker-supplied-id",
          company: "Stripe",
          role: "Frontend Engineer",
          description: "Build checkout interfaces with React and TypeScript.",
          location: "Remote",
          employmentType: "Full-time",
          experienceLevel: "Mid Level",
          salaryRange: "$140k - $170k",
          jobUrl: "https://stripe.com/jobs/123",
          sourceType: "MANUAL",
          status: "SAVED",
        });

      expect(created.status).toBe(201);
      expect(created.body.job.userId).toBe(alice.user.id);
      const jobId = created.body.job.id as string;

      const updated = await request(app)
        .put(`/api/jobs/${jobId}`)
        .set(alice.auth)
        .send({ role: "Senior Frontend Engineer", salaryRange: "$160k - $190k" });
      expect(updated.status).toBe(200);
      expect(updated.body.job.role).toBe("Senior Frontend Engineer");

      const statusRes = await request(app)
        .patch(`/api/jobs/${jobId}/status`)
        .set(alice.auth)
        .send({ status: "INTERVIEW" });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.job.status).toBe("INTERVIEW");

      const del = await request(app).delete(`/api/jobs/${jobId}`).set(alice.auth);
      expect(del.status).toBe(204);

      expect((await request(app).get(`/api/jobs/${jobId}`).set(alice.auth)).status).toBe(404);
    });

    it("supports pagination, search by company/role, status filter, statusCounts, and sorting", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const items = [
        { company: "Acme Corp", role: "Backend Engineer", status: "SAVED" },
        { company: "Beta Labs", role: "Frontend Engineer", status: "APPLIED" },
        { company: "Acme Corp", role: "Platform Engineer", status: "INTERVIEW" },
        { company: "Gamma AI", role: "Full-Stack Engineer", status: "APPLIED" },
      ];

      for (const item of items) {
        await request(app)
          .post("/api/jobs")
          .set(alice.auth)
          .send({
            company: item.company,
            role: item.role,
            description: "Role description text.",
            status: item.status,
          });
      }

      const page1 = await request(app).get("/api/jobs?page=1&limit=2&sort=newest").set(alice.auth);
      expect(page1.status).toBe(200);
      expect(page1.body.jobs).toHaveLength(2);
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });
      expect(page1.body.statusCounts.APPLIED).toBe(2);
      expect(page1.body.statusCounts.INTERVIEW).toBe(1);
      expect(page1.body.statusCounts.SAVED).toBe(1);

      const searchAcme = await request(app).get("/api/jobs?search=acme").set(alice.auth);
      expect(searchAcme.status).toBe(200);
      expect(searchAcme.body.jobs).toHaveLength(2);

      const filterApplied = await request(app).get("/api/jobs?status=APPLIED").set(alice.auth);
      expect(filterApplied.status).toBe(200);
      expect(filterApplied.body.jobs).toHaveLength(2);
    });

    it("extracts job details from pasted text without auto-saving", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const res = await request(app)
        .post("/api/jobs/extract/text")
        .set(alice.auth)
        .send({
          text: "Senior Product Engineer at Notion\nLocation: New York (Hybrid)\nFull-time\nCompensation: $170k - $210k\nLead editor experience improvements.",
        });

      expect(res.status).toBe(200);
      expect(res.body.extracted.company).toBe("Notion");
      expect(res.body.extracted.role).toBe("Senior Product Engineer");
      expect(res.body.extracted.location).toContain("New York");
      expect(res.body.extracted.employmentType).toBe("Full-time");
      expect(res.body.extracted.salaryRange).toContain("170k");
      expect(res.body.extracted.sourceType).toBe("TEXT");
      expect(stores.jobs).toHaveLength(0);
    });

    it("extracts job details via screenshot OCR and always deletes temporary files", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const ok = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", VALID_PNG_BUFFER, { filename: "job.png", contentType: "image/png" });

      expect(ok.status).toBe(200);
      expect(ok.body.extracted.company).toBe("Vercel");
      expect(ok.body.extracted.role).toBe("Senior Frontend Engineer");
      expect(ok.body.extracted.sourceType).toBe("SCREENSHOT");
      expect(seenTempFiles).toHaveLength(1);
      expect(fs.existsSync(seenTempFiles[0]!)).toBe(false);
      expect(stores.jobs).toHaveLength(0);

      // Even when OCR throws, temp file must be cleaned up
      shouldThrowOcr = true;
      const fail = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", VALID_PNG_BUFFER, { filename: "job.png", contentType: "image/png" });
      expect(fail.status).toBe(422);
      expect(seenTempFiles).toHaveLength(2);
      expect(fs.existsSync(seenTempFiles[1]!)).toBe(false);
    });

    it("extracts job details from public URL (JSON-LD) and handles restricted pages gracefully", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const ok = await request(app)
        .post("/api/jobs/extract/url")
        .set(alice.auth)
        .send({ url: "https://careers.linear.app/staff-backend" });

      expect(ok.status).toBe(200);
      expect(ok.body.extracted.company).toBe("Linear");
      expect(ok.body.extracted.role).toBe("Staff Backend Engineer");
      expect(ok.body.extracted.location).toContain("San Francisco");
      expect(ok.body.extracted.sourceType).toBe("URL");
      expect(stores.jobs).toHaveLength(0);

      mockUrlError = new AppError(
        422,
        "URL_ACCESS_RESTRICTED",
        "This site requires login or restricts automated access. Please paste the job description instead.",
      );
      const restricted = await request(app)
        .post("/api/jobs/extract/url")
        .set(alice.auth)
        .send({ url: "https://careers.example.com/private-role" });
      expect(restricted.status).toBe(422);
      expect(restricted.body.error.code).toBe("URL_ACCESS_RESTRICTED");
    });

    it("enforces cross-user isolation on jobs (returns 404)", async () => {
      const alice = await registerUser("alice@example.com", "Alice");
      const bob = await registerUser("bob@example.com", "Bob");

      const created = await request(app)
        .post("/api/jobs")
        .set(alice.auth)
        .send({
          company: "Secret Co",
          role: "Architect",
          description: "Alice only",
        });
      const jobId = created.body.job.id as string;

      expect((await request(app).get(`/api/jobs/${jobId}`).set(bob.auth)).status).toBe(404);
      expect(
        (await request(app).put(`/api/jobs/${jobId}`).set(bob.auth).send({ role: "Stolen" }))
          .status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/jobs/${jobId}/status`)
            .set(bob.auth)
            .send({ status: "ARCHIVED" })
        ).status,
      ).toBe(404);
      expect((await request(app).delete(`/api/jobs/${jobId}`).set(bob.auth)).status).toBe(404);

      const bobList = await request(app).get("/api/jobs").set(bob.auth);
      expect(bobList.body.jobs).toHaveLength(0);
    });
  });

  describe("Referral Contacts API, Duplicate Detection & Extraction", () => {
    it("creates, edits, searches, filters by company, paginates, and deletes referral contacts", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const c1 = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Ananya Sharma",
        company: "Vercel",
        designation: "Senior Frontend Engineer",
        email: "Ananya@Vercel.example",
        linkedinUrl: "https://www.linkedin.com/in/ananya-sharma/",
        notes: "Met at ReactConf",
      });
      expect(c1.status).toBe(201);
      expect(c1.body.referral.email).toBe("ananya@vercel.example");

      await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Rohan Mehta",
        company: "Stripe",
        designation: "Backend Engineer",
      });

      const listAll = await request(app).get("/api/referrals?page=1&limit=10").set(alice.auth);
      expect(listAll.status).toBe(200);
      expect(listAll.body.referrals).toHaveLength(2);
      expect(listAll.body.companies).toEqual(["Stripe", "Vercel"]);

      const byCompany = await request(app).get("/api/referrals?company=Vercel").set(alice.auth);
      expect(byCompany.body.referrals).toHaveLength(1);
      expect(byCompany.body.referrals[0].name).toBe("Ananya Sharma");

      const bySearch = await request(app).get("/api/referrals?search=Backend").set(alice.auth);
      expect(bySearch.body.referrals).toHaveLength(1);
      expect(bySearch.body.referrals[0].name).toBe("Rohan Mehta");

      const updated = await request(app)
        .put(`/api/referrals/${c1.body.referral.id}`)
        .set(alice.auth)
        .send({ designation: "Staff Frontend Engineer" });
      expect(updated.status).toBe(200);
      expect(updated.body.referral.designation).toBe("Staff Frontend Engineer");

      expect(
        (await request(app).delete(`/api/referrals/${c1.body.referral.id}`).set(alice.auth)).status,
      ).toBe(204);
    });

    it("enforces duplicate priority: email -> LinkedIn URL -> company + name (allows same name at different company)", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const first = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Priya Nair",
        company: "Linear",
        designation: "Product Engineer",
        email: "priya@linear.example",
        linkedinUrl: "https://www.linkedin.com/in/priya-nair/",
      });
      expect(first.status).toBe(201);

      // Priority 1: Normalized email match
      const dupEmail = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Different Name",
        company: "Other Co",
        email: "  PRIYA@linear.example  ",
      });
      expect(dupEmail.status).toBe(409);
      expect(dupEmail.body.error.code).toBe("DUPLICATE_REFERRAL");
      expect(dupEmail.body.error.matchReason).toBe("EMAIL");
      expect(dupEmail.body.error.existingContact.id).toBe(first.body.referral.id);
      expect(dupEmail.body.error.existingContact).not.toHaveProperty("userId");

      // Priority 2: Normalized LinkedIn URL match
      const dupLinkedin = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Different Name",
        company: "Other Co",
        linkedinUrl: "http://linkedin.com/in/priya-nair?trk=profile",
      });
      expect(dupLinkedin.status).toBe(409);
      expect(dupLinkedin.body.error.matchReason).toBe("LINKEDIN_URL");

      // Priority 3: Company + normalized name match
      const dupCompanyName = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "  priya   nair ",
        company: "linear",
      });
      expect(dupCompanyName.status).toBe(409);
      expect(dupCompanyName.body.error.matchReason).toBe("COMPANY_AND_NAME");

      // Same name at a DIFFERENT company must be allowed!
      const differentCompany = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Priya Nair",
        company: "Stripe",
      });
      expect(differentCompany.status).toBe(201);

      // Duplicate check also runs on update
      const dupOnUpdate = await request(app)
        .put(`/api/referrals/${differentCompany.body.referral.id}`)
        .set(alice.auth)
        .send({ email: "priya@linear.example" });
      expect(dupOnUpdate.status).toBe(409);
      expect(dupOnUpdate.body.error.matchReason).toBe("EMAIL");
    });

    it("extracts referral contact info from pasted text and screenshot OCR with temp file cleanup", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const textRes = await request(app)
        .post("/api/referrals/extract/text")
        .set(alice.auth)
        .send({
          text: "Kiran Verma\nStaff Engineer at Cloudflare\nEmail: kiran@cloudflare.example\nhttps://linkedin.com/in/kiran-verma",
        });

      expect(textRes.status).toBe(200);
      expect(textRes.body.extracted.name).toBe("Kiran Verma");
      expect(textRes.body.extracted.company).toBe("Cloudflare");
      expect(textRes.body.extracted.designation).toBe("Staff Engineer");
      expect(textRes.body.extracted.email).toBe("kiran@cloudflare.example");
      expect(textRes.body.extracted.sourceType).toBe("TEXT");
      expect(stores.referralContacts).toHaveLength(0);

      ocrTextToReturn =
        "Meera Iyer\nEngineering Manager at GitHub\nmeera@github.example\nhttps://linkedin.com/in/meera-iyer";
      const ocrRes = await request(app)
        .post("/api/referrals/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", VALID_PNG_BUFFER, {
          filename: "profile.png",
          contentType: "image/png",
        });
      expect(ocrRes.status).toBe(200);
      expect(ocrRes.body.extracted.name).toBe("Meera Iyer");
      expect(ocrRes.body.extracted.company).toBe("GitHub");
      expect(seenTempFiles).toHaveLength(1);
      expect(fs.existsSync(seenTempFiles[0]!)).toBe(false);
    });

    it("enforces cross-user isolation on referral contacts", async () => {
      const alice = await registerUser("alice@example.com", "Alice");
      const bob = await registerUser("bob@example.com", "Bob");

      const created = await request(app).post("/api/referrals").set(alice.auth).send({
        name: "Private Contact",
        company: "Acme",
      });
      const id = created.body.referral.id as string;

      expect((await request(app).get(`/api/referrals/${id}`).set(bob.auth)).status).toBe(404);
      expect(
        (await request(app).put(`/api/referrals/${id}`).set(bob.auth).send({ name: "Hack" }))
          .status,
      ).toBe(404);
      expect((await request(app).delete(`/api/referrals/${id}`).set(bob.auth)).status).toBe(404);

      const bobList = await request(app).get("/api/referrals").set(bob.auth);
      expect(bobList.body.referrals).toHaveLength(0);
    });
  });

  describe("Security, SSRF & Upload Validation", () => {
    it("returns 401 for unauthenticated requests to all Phase 4 endpoints", async () => {
      expect((await request(app).get("/api/jobs")).status).toBe(401);
      expect((await request(app).post("/api/jobs").send({})).status).toBe(401);
      expect((await request(app).post("/api/jobs/extract/text").send({ text: "x" })).status).toBe(
        401,
      );
      expect((await request(app).post("/api/jobs/extract/url").send({ url: "x" })).status).toBe(
        401,
      );
      expect((await request(app).post("/api/jobs/extract/screenshot")).status).toBe(401);
      expect((await request(app).get("/api/referrals")).status).toBe(401);
      expect((await request(app).post("/api/referrals").send({})).status).toBe(401);
      expect(
        (await request(app).post("/api/referrals/extract/text").send({ text: "x" })).status,
      ).toBe(401);
      expect((await request(app).post("/api/referrals/extract/screenshot")).status).toBe(401);
    });

    it("blocks private/internal URLs, redirects to internal IPs, and non-HTTP protocols (SSRF defense)", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const blockedUrls = [
        "http://localhost:4000/api/health",
        "http://127.0.0.1/admin",
        "http://169.254.169.254/latest/meta-data/",
        "http://internal.test/jobs",
        "http://rebind.test/jobs",
        "http://[::1]/secret",
        "http://[::ffff:127.0.0.1]/secret",
        "http://user:pass@example.com/jobs",
        "file:///etc/passwd",
      ];

      for (const badUrl of blockedUrls) {
        const res = await request(app)
          .post("/api/jobs/extract/url")
          .set(alice.auth)
          .send({ url: badUrl });
        expect(res.status, `expected ${badUrl} to be blocked`).toBe(400);
      }

      // Redirect to private IP must also be blocked
      const fetcher = createSafePublicUrlFetcher(
        async () => [{ address: "93.184.216.34" }],
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "http://127.0.0.1/internal" },
          }),
      );
      await expect(fetcher("https://public.example.com/job")).rejects.toMatchObject({
        statusCode: 400,
        code: "SSRF_BLOCKED",
      });
    });

    it("rejects invalid screenshot uploads, spoofed image magic bytes, and oversized files", async () => {
      const alice = await registerUser("alice@example.com", "Alice");

      const wrongType = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", Buffer.from("plain text"), {
          filename: "notes.txt",
          contentType: "text/plain",
        });
      expect(wrongType.status).toBe(400);
      expect(wrongType.body.error.code).toBe("INVALID_IMAGE_TYPE");

      const spoofed = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", Buffer.from("definitely not a png file"), {
          filename: "fake.png",
          contentType: "image/png",
        });
      expect(spoofed.status).toBe(400);
      expect(spoofed.body.error.code).toBe("INVALID_IMAGE_FILE");

      const oversized = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(alice.auth)
        .attach("screenshot", Buffer.alloc(6 * 1024 * 1024, 0), {
          filename: "big.png",
          contentType: "image/png",
        });
      expect(oversized.status).toBe(413);
      expect(oversized.body.error.code).toBe("FILE_TOO_LARGE");
      expect(oversized.body.error.message).toContain("Screenshot file");
      expect(seenTempFiles).toHaveLength(0);
    });
  });
});
