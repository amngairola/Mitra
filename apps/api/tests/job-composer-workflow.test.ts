import { isTransientDatabaseError, Prisma, withTransientDbRetry } from "@applyflow/database";
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { EmailGenerationService } from "../src/modules/ai/emailGenerationService.js";
import { GeminiEmailFallback } from "../src/modules/ai/geminiEmailFallback.js";
import { HuggingFaceEmailModel } from "../src/modules/ai/huggingFaceEmailModel.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { extractJobFromHtml, extractJobFromText } from "../src/utils/jobExtractor.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "job-composer-access-secret-minimum-32-chars",
  refreshSecret: "job-composer-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

const VALID_PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function buildValidEmailJson(company: string, role: string, name: string) {
  return JSON.stringify({
    alternatives: [
      {
        style: "concise",
        label: "Concise & Direct",
        subject: `${role} at ${company} — ${name}`,
        body: `Hi ${company} team, I saw the ${role} opening and wanted to reach out directly. Recently I built Collabb with React, Node.js, PostgreSQL, and Socket.IO, handling API design, authentication, and deployment. Would you be open to a short conversation this week? Best, ${name}`,
      },
      {
        style: "technical",
        label: "Technical & Project-Focused",
        subject: `Full-stack background for ${role}`,
        body: `Hi team, my recent work lines up closely with the ${role} position at ${company}. On Collabb I implemented REST APIs, real-time state updates, and PostgreSQL persistence with TypeScript and Node.js. Happy to walk through architecture decisions or share code anytime. Best, ${name}`,
      },
      {
        style: "startup",
        label: "Startup-Focused",
        subject: `Shipping for ${company} (${role})`,
        body: `Hi ${company} team, I enjoy owning features end-to-end from schema design to UI polish. Recently I shipped Collabb using React, Node.js, Redis, and PostgreSQL while handling testing and live deployment independently. I would love to connect briefly about the role. Best, ${name}`,
      },
    ],
  });
}

describe("Job Extraction, Job-to-Email Auto-Population, and Resilience", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  async function registerAndAuth(app: ReturnType<typeof createApp>, email: string, name: string) {
    const res = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    expect(res.status).toBe(201);
    return {
      userId: res.body.user.id as string,
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  describe("1. Structured job extraction (text, HTML JSON-LD, OCR)", () => {
    it("extracts all available fields from a detailed job description without losing original text", () => {
      const jd = [
        "Fullstack Developer at LnP Infotech Pvt. Ltd.",
        "Location: Pune, India",
        "Employment Type: Full-time",
        "Work Mode: Hybrid",
        "Salary: ₹8-12 LPA",
        "Experience: 2-4 years of experience",
        "Application Deadline: 2026-12-31",
        "Apply here: https://careers.lnpinfotech.example/apply/fullstack",
        "Recruiter: Priya Sharma",
        "Email: priya@lnpinfotech.example",
        "Phone: +91 9876543210",
        "https://www.linkedin.com/in/priya-sharma-hr",
        "Includes ESOPs and relocation assistance.",
        "",
        "Responsibilities:",
        "- Build scalable REST APIs using Node.js, Express.js, and PostgreSQL",
        "- Develop responsive user interfaces in React and TypeScript",
        "",
        "Required Qualifications:",
        "- B.Tech in Computer Science or equivalent",
        "- Strong hands-on experience with React, Node.js, TypeScript, and PostgreSQL",
        "",
        "Preferred Skills:",
        "- Exposure to Docker, Redis, and CI/CD pipelines",
      ].join("\n");

      const extracted = extractJobFromText(jd, "TEXT");
      expect(extracted.company).toBe("LnP Infotech Pvt. Ltd.");
      expect(extracted.role).toBe("Fullstack Developer");
      expect(extracted.location).toBe("Pune, India");
      expect(extracted.employmentType).toBe("Full-time");
      expect(extracted.workMode).toBe("Hybrid");
      expect(extracted.minExperienceYears).toBe(2);
      expect(extracted.maxExperienceYears).toBe(4);
      expect(extracted.experienceLevel).toBe("Mid Level");
      expect(extracted.salaryRange).toContain("LPA");
      expect(extracted.requiredSkills).toEqual(
        expect.arrayContaining(["React", "Node.js", "TypeScript", "PostgreSQL"]),
      );
      expect(extracted.preferredSkills).toEqual(
        expect.arrayContaining(["Docker", "Redis", "CI/CD"]),
      );
      expect(extracted.responsibilities.length).toBeGreaterThanOrEqual(2);
      expect(extracted.qualifications.length).toBeGreaterThanOrEqual(2);
      expect(extracted.educationRequirements.length).toBeGreaterThanOrEqual(1);
      expect(extracted.applicationUrl).toBe("https://careers.lnpinfotech.example/apply/fullstack");
      expect(extracted.applicationDeadline).toBe("2026-12-31");
      expect(extracted.recruiterContact).toEqual({
        name: "Priya Sharma",
        email: "priya@lnpinfotech.example",
        phone: "+91 9876543210",
        linkedinUrl: "https://www.linkedin.com/in/priya-sharma-hr",
      });
      expect(extracted.additionalNotes.length).toBeGreaterThanOrEqual(1);
      expect(extracted.description).toBe(jd);
    });

    it("never fabricates missing fields for sparse job descriptions", () => {
      const extracted = extractJobFromText("Looking for a curious builder to join our small team.", "TEXT");
      expect(extracted.company).toBe("");
      expect(extracted.role).toBe("");
      expect(extracted.location).toBe("");
      expect(extracted.workMode).toBe("");
      expect(extracted.employmentType).toBe("");
      expect(extracted.experienceLevel).toBe("");
      expect(extracted.minExperienceYears).toBeNull();
      expect(extracted.maxExperienceYears).toBeNull();
      expect(extracted.salaryRange).toBe("");
      expect(extracted.requiredSkills).toEqual([]);
      expect(extracted.preferredSkills).toEqual([]);
      expect(extracted.responsibilities).toEqual([]);
      expect(extracted.qualifications).toEqual([]);
      expect(extracted.educationRequirements).toEqual([]);
      expect(extracted.applicationUrl).toBe("");
      expect(extracted.applicationDeadline).toBe("");
      expect(extracted.recruiterContact).toBeNull();
    });

    it("extracts JSON-LD JobPosting metadata including TELECOMMUTE, validThrough, and baseSalary", () => {
      const html = `
        <html>
          <head>
            <script type="application/ld+json">
              {
                "@context": "https://schema.org/",
                "@type": "JobPosting",
                "title": "Backend Engineer",
                "hiringOrganization": { "@type": "Organization", "name": "Acme Cloud" },
                "jobLocationType": "TELECOMMUTE",
                "employmentType": "FULL_TIME",
                "validThrough": "2026-12-30T23:59:59Z",
                "baseSalary": {
                  "currency": "USD",
                  "value": { "minValue": 120000, "maxValue": 150000, "unitText": "YEAR" }
                },
                "description": "<p>Build distributed APIs with TypeScript, Node.js, and PostgreSQL.</p>"
              }
            </script>
          </head>
          <body><main><h1>Ignored Fallback</h1></main></body>
        </html>
      `;
      const extracted = extractJobFromHtml(html, "https://acme.example/jobs/backend");
      expect(extracted.company).toBe("Acme Cloud");
      expect(extracted.role).toBe("Backend Engineer");
      expect(extracted.workMode).toBe("Remote");
      expect(extracted.employmentType).toBe("FULL_TIME");
      expect(extracted.applicationDeadline).toBe("2026-12-30");
      expect(extracted.salaryRange).toBe("USD 120000-150000 YEAR");
      expect(extracted.description).toContain("TypeScript, Node.js, and PostgreSQL");
      expect(extracted.requiredSkills).toEqual(
        expect.arrayContaining(["TypeScript", "Node.js", "PostgreSQL"]),
      );
    });

    it("extracts job fields from a screenshot via OCR without saving automatically", async () => {
      const ocrEngine = vi.fn(async () =>
        [
          "Software Engineer at Orbit Labs",
          "Location: Remote",
          "Employment Type: Full-time",
          "Required: React, TypeScript, Prisma, PostgreSQL",
        ].join("\n"),
      );
      const app = createApp({
        ...stores,
        tokenConfig: TOKEN_CONFIG,
        ocrEngine,
      });
      const { auth } = await registerAndAuth(app, "ocr@example.com", "OCR User");

      const res = await request(app)
        .post("/api/jobs/extract/screenshot")
        .set(auth)
        .attach("screenshot", VALID_PNG_1X1, {
          filename: "job.png",
          contentType: "image/png",
        });

      expect(res.status).toBe(200);
      expect(ocrEngine).toHaveBeenCalledTimes(1);
      expect(res.body.extracted.company).toBe("Orbit Labs");
      expect(res.body.extracted.role).toBe("Software Engineer");
      expect(res.body.extracted.workMode).toBe("Remote");
      expect(res.body.extracted.sourceType).toBe("SCREENSHOT");
      expect(stores.jobs).toHaveLength(0);
    });
  });

  describe("2. Duplicate job detection & cross-user isolation", () => {
    it("blocks duplicate jobs by company+role or normalized jobUrl, while allowing different users", async () => {
      const app = createApp({
        ...stores,
        tokenConfig: TOKEN_CONFIG,
      });
      const userA = await registerAndAuth(app, "alice@example.com", "Alice");
      const userB = await registerAndAuth(app, "bob@example.com", "Bob");

      const first = await request(app).post("/api/jobs").set(userA.auth).send({
        company: "LnP Infotech Pvt. Ltd.",
        role: "Fullstack",
        description: "Build full-stack web apps with React and Node.js.",
        jobUrl: "https://lnp.example/jobs/fullstack/?utm_source=linkedin",
        sourceType: "TEXT",
        status: "SAVED",
      });
      expect(first.status).toBe(201);

      const dupCompanyRole = await request(app).post("/api/jobs").set(userA.auth).send({
        company: "  lnp   infotech pvt. ltd. ",
        role: "fullstack",
        description: "Duplicate role attempt.",
        sourceType: "MANUAL",
        status: "SAVED",
      });
      expect(dupCompanyRole.status).toBe(409);
      expect(dupCompanyRole.body.error.code).toBe("DUPLICATE_JOB");

      const dupUrl = await request(app).post("/api/jobs").set(userA.auth).send({
        company: "Different Name",
        role: "Different Role",
        description: "Duplicate URL attempt.",
        jobUrl: "https://lnp.example/jobs/fullstack",
        sourceType: "URL",
        status: "SAVED",
      });
      expect(dupUrl.status).toBe(409);
      expect(dupUrl.body.error.code).toBe("DUPLICATE_JOB");

      const bobJob = await request(app).post("/api/jobs").set(userB.auth).send({
        company: "LnP Infotech Pvt. Ltd.",
        role: "Fullstack",
        description: "Same job saved by a different user.",
        jobUrl: "https://lnp.example/jobs/fullstack",
        sourceType: "URL",
        status: "SAVED",
      });
      expect(bobJob.status).toBe(201);

      const bobReadsAlice = await request(app)
        .get(`/api/jobs/${first.body.job.id}`)
        .set(userB.auth);
      expect(bobReadsAlice.status).toBe(404);
    });
  });

  describe("3. Job-to-Email auto-population & full JD prompt grounding", () => {
    it("returns extractedDetails from GET /api/jobs/:id and passes >600 chars of JD + required skills into the outreach prompt", async () => {
      let capturedUserPrompt = "";
      const runner = vi.fn(async ({ userPrompt }: { systemPrompt: string; userPrompt: string }) => {
        capturedUserPrompt = userPrompt;
        return buildValidEmailJson("LnP Infotech Pvt. Ltd.", "Fullstack", "Aman");
      });

      const app = createApp({
        ...stores,
        tokenConfig: TOKEN_CONFIG,
        outreachLlmRunner: runner,
      });
      const userA = await registerAndAuth(app, "aman@example.com", "Aman");
      const userB = await registerAndAuth(app, "other@example.com", "Other");

      await request(app).post("/api/profile/skills").set(userA.auth).send({
        name: "PostgreSQL",
        category: "Database",
      });
      await request(app).post("/api/profile/projects").set(userA.auth).send({
        name: "Collabb",
        description: "Real-time collaborative code editor built with React, Node.js, Socket.IO, Redis, and PostgreSQL.",
        technologies: ["React", "Node.js", "Socket.IO", "Redis", "PostgreSQL"],
      });

      const filler = "We value ownership, clean architecture, automated testing, and reliable production deployments across our engineering team. ".repeat(8);
      const longDescription = [
        "We are hiring a Fullstack Engineer to own web applications end-to-end.",
        filler,
        "UNIQUE_TAIL_MARKER_2026: Must have hands-on experience with TypeScript, GraphQL, PostgreSQL, and Redis.",
        "Recruiter: Priya Sharma",
        "Email: priya@lnpinfotech.example",
      ].join("\n");
      expect(longDescription.length).toBeGreaterThan(900);

      const jobRes = await request(app).post("/api/jobs").set(userA.auth).send({
        company: "LnP Infotech Pvt. Ltd.",
        role: "Fullstack",
        description: longDescription,
        sourceType: "TEXT",
        status: "SAVED",
      });
      expect(jobRes.status).toBe(201);

      const jobId = jobRes.body.job.id as string;
      const fetched = await request(app).get(`/api/jobs/${jobId}`).set(userA.auth);
      expect(fetched.status).toBe(200);
      expect(fetched.body.job.extractedDetails.requiredSkills).toEqual(
        expect.arrayContaining(["TypeScript", "GraphQL", "PostgreSQL", "Redis"]),
      );
      expect(fetched.body.job.extractedDetails.recruiterContact?.email).toBe("priya@lnpinfotech.example");

      const gen = await request(app)
        .post("/api/outreach/generate")
        .set(userA.auth)
        .send({
          channel: "email",
          purpose: "job_application",
          tone: "professional_direct",
          action: "generate",
          jobId,
        });

      expect(gen.status).toBe(200);
      expect(runner).toHaveBeenCalledTimes(1);
      expect(capturedUserPrompt).toContain("UNIQUE_TAIL_MARKER_2026");
      expect(capturedUserPrompt).toContain("GraphQL");
      expect(gen.body.analysis.requiredSkills).toEqual(
        expect.arrayContaining(["PostgreSQL", "Redis"]),
      );
      expect(gen.body.contextSummary.company).toBe("LnP Infotech Pvt. Ltd.");
      expect(gen.body.contextSummary.role).toBe("Fullstack");

      const crossUserGen = await request(app)
        .post("/api/outreach/generate")
        .set(userB.auth)
        .send({
          channel: "email",
          purpose: "job_application",
          tone: "professional_direct",
          action: "generate",
          jobId,
        });
      expect(crossUserGen.status).toBe(404);
    });
  });

  describe("4. Transient DB recovery & Qwen/Gemini fallback resilience", () => {
    it("detects transient Neon/PostgreSQL disconnect errors and retries read-only operations once", async () => {
      const adminDisconnect = Object.assign(
        new Error("terminating connection due to administrator command"),
        { code: "E57P01" },
      );
      const uniqueError = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.0.0",
      });

      expect(isTransientDatabaseError(adminDisconnect)).toBe(true);
      expect(isTransientDatabaseError({ code: "57P01" })).toBe(true);
      expect(isTransientDatabaseError({ code: "P1017" })).toBe(true);
      expect(isTransientDatabaseError({ code: "P2024" })).toBe(true);
      expect(isTransientDatabaseError(uniqueError)).toBe(false);

      const reconnect = vi.fn(async () => undefined);
      let attempts = 0;
      const value = await withTransientDbRetry(
        async () => {
          attempts += 1;
          if (attempts === 1) throw adminDisconnect;
          return "recovered";
        },
        { delayMs: 0, reconnect },
      );
      expect(value).toBe("recovered");
      expect(attempts).toBe(2);
      expect(reconnect).toHaveBeenCalledTimes(1);

      let nonTransientAttempts = 0;
      await expect(
        withTransientDbRetry(
          async () => {
            nonTransientAttempts += 1;
            throw uniqueError;
          },
          { delayMs: 0, reconnect },
        ),
      ).rejects.toThrow(/Unique constraint/);
      expect(nonTransientAttempts).toBe(1);
    });

    it("maps E57P01 in errorHandler to a safe 503 SERVICE_UNAVAILABLE without leaking SQL details", async () => {
      const miniApp = express();
      miniApp.get("/boom", (_req, _res, next) => {
        next(
          Object.assign(
            new Error("E57P01: terminating connection due to administrator command SELECT * FROM secret_table"),
            { code: "E57P01" },
          ),
        );
      });
      miniApp.use(errorHandler);

      const res = await request(miniApp).get("/boom");
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("SERVICE_UNAVAILABLE");
      expect(JSON.stringify(res.body)).not.toContain("secret_table");
      expect(JSON.stringify(res.body)).not.toContain("E57P01");
    });

    it("falls back to Gemini when HF_TOKEN is missing and fails cleanly when both providers fail", async () => {
      const primaryUnconfigured = new HuggingFaceEmailModel({ token: "" });
      const geminiWorking = new GeminiEmailFallback(
        { apiKey: "fake-gemini-key" },
        async () => buildValidEmailJson("Acme", "Engineer", "Aman"),
      );
      const serviceWithFallback = new EmailGenerationService({
        primaryModel: primaryUnconfigured,
        fallbackModel: geminiWorking,
      });

      const ok = await serviceWithFallback.generate({
        requestId: "req-fallback-1",
        taskType: "email:job_application",
        action: "generate",
        systemPrompt: "sys",
        userPrompt: "usr",
        parseAndValidate: (raw) => JSON.parse(raw) as { alternatives: unknown[] },
      });
      expect(ok.provider).toBe("gemini");
      expect(ok.fallbackUsed).toBe(true);
      expect(ok.fallbackReason).toBe("missing_hf_token");

      const geminiFailing = new GeminiEmailFallback(
        { apiKey: "fake-gemini-key" },
        async () => {
          throw new Error("Upstream Gemini outage");
        },
      );
      const serviceBothFail = new EmailGenerationService({
        primaryModel: primaryUnconfigured,
        fallbackModel: geminiFailing,
      });

      await expect(
        serviceBothFail.generate({
          requestId: "req-fallback-2",
          taskType: "email:job_application",
          action: "generate",
          systemPrompt: "sys",
          userPrompt: "usr",
          parseAndValidate: (raw) => JSON.parse(raw),
        }),
      ).rejects.toMatchObject({
        statusCode: 503,
        code: "AI_GENERATION_FAILED",
      });
    });
  });
});
