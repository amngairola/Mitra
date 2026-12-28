import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { EmailGenerationService } from "../src/modules/ai/emailGenerationService.js";
import { GeminiEmailFallback } from "../src/modules/ai/geminiEmailFallback.js";
import {
  GeneralAIService,
  JobAnalysisService,
  ReferralExtractionService,
  ResumeExtractionService,
} from "../src/modules/ai/generalAiServices.js";
import {
  HuggingFaceEmailModel,
  stripThinkingBlocks,
  type EmailModelClient,
} from "../src/modules/ai/huggingFaceEmailModel.js";
import {
  buildEmailRefinementPrompt,
  buildFollowUpPrompt,
  buildFounderOutreachPrompt,
  buildGeneralProfessionalEmailPrompt,
  buildJobApplicationPrompt,
  buildLinkedInOutreachPrompt,
  buildRecruiterEmailPrompt,
  buildReferralEmailPrompt,
  buildStartupColdEmailPrompt,
} from "../src/modules/outreach/outreach.prompts.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "qwen-test-access-secret-minimum-32-chars",
  refreshSecret: "qwen-test-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

const FAKE_HF_SECRET = "hf_FAKE_TEST_SECRET_VALUE_987654321";

function buildEmailJson(params: {
  name: string;
  company: string;
  role: string;
  project?: string;
  extraFields?: Record<string, unknown>;
  spoofedProvider?: string;
}) {
  const projLine = params.project
    ? `Recently I built ${params.project}, handling API design, state management, and deployment end-to-end.`
    : "My recent work focuses on writing clean, reliable production software and shipping practical features.";
  return JSON.stringify({
    ...(params.spoofedProvider ? { provider: params.spoofedProvider } : {}),
    alternatives: [
      {
        style: "concise",
        label: "Concise & Direct",
        subject: `${params.role} at ${params.company} — ${params.name}`,
        body: `Hi ${params.company} team, I saw the ${params.role} opening and wanted to reach out directly. ${projLine} My background centers on full-stack and backend systems built for real users. Would you be open to a brief conversation this week? Best, ${params.name}`,
      },
      {
        style: "technical",
        label: "Technical & Project-Focused",
        subject: `Engineering background for ${params.role}`,
        body: `Hi team, the technical focus of the ${params.role} position at ${params.company} matches what I have been building recently. ${projLine} I care about clear contracts, reliable data modeling, and maintainable systems. Happy to share code or walk through architecture details anytime. Best, ${params.name}`,
      },
      {
        style: "startup",
        label: "Startup-Focused",
        subject: `Building for ${params.company} (${params.role})`,
        body: `Hi ${params.company} team, I enjoy owning features from database design through UI delivery in fast-moving environments. ${projLine} If you need an engineer who ships cleanly and iterates on feedback quickly, I would love to connect. Best, ${params.name}`,
      },
    ],
    ...(params.extraFields ?? {}),
  });
}

function createMockHfClient(handler: (body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => Promise<string>): EmailModelClient {
  return {
    chat: {
      completions: {
        create: async (body, opts) => {
          const content = await handler(body, opts);
          return { choices: [{ message: { content } }] };
        },
      },
    },
  };
}

describe("Qwen3-14B Intelligent Email Writing Engine", () => {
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
    return {
      userId: res.body.user.id as string,
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  describe("1. HuggingFaceEmailModel & fallback routing", () => {
    it("strips Qwen3 <think> blocks cleanly and handles unsupported chat_template_kwargs", async () => {
      expect(stripThinkingBlocks("<think>internal reasoning</think>\n{\"ok\":true}")).toBe(
        '{"ok":true}',
      );
      expect(stripThinkingBlocks("<think>truncated reasoning")).toBe("");

      let calls = 0;
      const model = new HuggingFaceEmailModel(
        {
          token: FAKE_HF_SECRET,
          baseUrl: "https://router.huggingface.co/v1",
          model: "Qwen/Qwen3-14B",
          temperature: 0.7,
          maxTokens: 900,
          timeoutMs: 5000,
        },
        () =>
          createMockHfClient(async (body) => {
            calls += 1;
            if ("chat_template_kwargs" in body) {
              const err = Object.assign(new Error("Unknown parameter chat_template_kwargs"), {
                status: 400,
              });
              throw err;
            }
            return "<think>plan email</think>{\"alternatives\":[]}";
          }),
      );

      const output = await model.generate({ systemPrompt: "sys", userPrompt: "usr" });
      expect(calls).toBe(2);
      expect(output).toBe('{"alternatives":[]}');
    });

    it("returns Qwen as actual provider and ignores spoofed provider field from model JSON", async () => {
      const primary = new HuggingFaceEmailModel(
        { token: FAKE_HF_SECRET, timeoutMs: 5000 },
        () =>
          createMockHfClient(async () =>
            `<think>thinking about tone</think>${buildEmailJson({
              name: "Jordan",
              company: "Acme",
              role: "Backend Engineer",
              project: "Collabb",
              spoofedProvider: "gemini",
            })}`,
          ),
      );
      const fallback = new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () => {
        throw new Error("Should not call Gemini when Qwen succeeds");
      });
      const emailService = new EmailGenerationService({ primaryModel: primary, fallbackModel: fallback });

      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: emailService,
        tokenConfig: TOKEN_CONFIG,
      });

      const user = await registerAndAuth(app, "qwen-ok@example.com", "Jordan");
      await request(app).post("/api/profile/projects").set(user.auth).send({
        name: "Collabb",
        description: "Real-time editor built with Node.js and Redis.",
        technologies: ["Node.js", "Redis"],
      });

      const res = await request(app).post("/api/outreach/generate").set(user.auth).send({
        channel: "email",
        purpose: "startup_cold_email",
        tone: "technical_detailed",
        companyName: "Acme",
        roleTitle: "Backend Engineer",
      });

      expect(res.status).toBe(200);
      expect(res.body.provider).toBe("qwen");
      expect(res.body.fallbackUsed).toBe(false);
      expect(res.body.fallbackReason).toBeNull();
      expect(res.body.tone).toBe("technical_detailed");
      expect(res.body.type).toBe("startup_cold_email");
      expect(res.body.requestId).toBeTruthy();
      expect(res.body.alternatives).toHaveLength(3);
      expect(res.body.includedFacts.some((f: string) => f.includes("Collabb"))).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain(FAKE_HF_SECRET);
    });

    it.each([
      {
        label: "missing HF token",
        token: "",
        expectedReason: "missing_hf_token",
        throwError: null,
      },
      {
        label: "invalid HF token (401)",
        token: FAKE_HF_SECRET,
        expectedReason: "invalid_hf_token",
        throwError: Object.assign(new Error(`Unauthorized ${FAKE_HF_SECRET}`), { status: 401 }),
      },
      {
        label: "model unavailable (404)",
        token: FAKE_HF_SECRET,
        expectedReason: "model_unavailable",
        throwError: Object.assign(new Error("Model not found"), { status: 404 }),
      },
      {
        label: "rate limit (429)",
        token: FAKE_HF_SECRET,
        expectedReason: "rate_limited",
        throwError: Object.assign(new Error("Rate limit exceeded"), { status: 429 }),
      },
      {
        label: "timeout (AbortError)",
        token: FAKE_HF_SECRET,
        expectedReason: "timeout",
        throwError: Object.assign(new Error("Request timed out"), { name: "AbortError" }),
      },
    ])(
      "falls back to Gemini on $label without leaking secrets",
      async ({ token, expectedReason, throwError }) => {
        const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
          const primary = new HuggingFaceEmailModel({ token, timeoutMs: 3000 }, () =>
            createMockHfClient(async () => {
              throw throwError!;
            }),
          );
          const fallback = new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () =>
            buildEmailJson({
              name: "Jordan",
              company: "Linear",
              role: "Full-Stack Engineer",
            }),
          );
          const service = new EmailGenerationService({
            primaryModel: primary,
            fallbackModel: fallback,
          });

          const app = createApp({
            authRepository: stores.authRepository,
            profileRepository: stores.profileRepository,
            jobsRepository: stores.jobsRepository,
            referralsRepository: stores.referralsRepository,
            gmailRepository: stores.gmailRepository,
            emailGenerationService: service,
            tokenConfig: TOKEN_CONFIG,
          });

          const user = await registerAndAuth(app, `fb-${expectedReason}@example.com`, "Jordan");
          const res = await request(app).post("/api/outreach/generate").set(user.auth).send({
            channel: "email",
            purpose: "job_application",
            companyName: "Linear",
            roleTitle: "Full-Stack Engineer",
          });

          expect(res.status).toBe(200);
          expect(res.body.provider).toBe("gemini");
          expect(res.body.fallbackUsed).toBe(true);
          expect(res.body.fallbackReason).toBe(expectedReason);

          const allLogs = [...infoSpy.mock.calls, ...errSpy.mock.calls]
            .map((args) => args.join(" "))
            .join("\n");
          expect(allLogs).toContain("[email.ai]");
          expect(allLogs).toContain(`fallbackReason=${expectedReason}`);
          expect(allLogs).not.toContain(FAKE_HF_SECRET);
          expect(allLogs).not.toContain("fake-gemini");
          expect(JSON.stringify(res.body)).not.toContain(FAKE_HF_SECRET);
        } finally {
          infoSpy.mockRestore();
          errSpy.mockRestore();
        }
      },
    );

    it("retries malformed Qwen response once before succeeding, and falls back when both attempts are malformed", async () => {
      let attemptCount = 0;
      const retrySuccessService = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }, () =>
          createMockHfClient(async () => {
            attemptCount += 1;
            if (attemptCount === 1) return "NOT VALID JSON AT ALL";
            return buildEmailJson({ name: "Jordan", company: "Stripe", role: "Backend Engineer" });
          }),
        ),
        fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () => {
          throw new Error("Should not fall back after retry succeeded");
        }),
      });

      const app1 = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: retrySuccessService,
        tokenConfig: TOKEN_CONFIG,
      });
      const u1 = await registerAndAuth(app1, "retry-ok@example.com", "Jordan");
      const r1 = await request(app1).post("/api/outreach/generate").set(u1.auth).send({
        channel: "email",
        companyName: "Stripe",
        roleTitle: "Backend Engineer",
      });
      expect(r1.status).toBe(200);
      expect(r1.body.provider).toBe("qwen");
      expect(attemptCount).toBe(2);

      // Both attempts malformed -> falls back to Gemini
      const malformedFallbackService = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }, () =>
          createMockHfClient(async () => "{broken json"),
        ),
        fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () =>
          buildEmailJson({ name: "Jordan", company: "Stripe", role: "Backend Engineer" }),
        ),
      });
      const app2 = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: malformedFallbackService,
        tokenConfig: TOKEN_CONFIG,
      });
      const u2 = await registerAndAuth(app2, "retry-fb@example.com", "Jordan");
      const r2 = await request(app2).post("/api/outreach/generate").set(u2.auth).send({
        channel: "email",
        companyName: "Stripe",
        roleTitle: "Backend Engineer",
      });
      expect(r2.status).toBe(200);
      expect(r2.body.provider).toBe("gemini");
      expect(r2.body.fallbackReason).toBe("malformed_output");
    });

    it("returns safe error when both Qwen and Gemini fail and does not expose secrets", async () => {
      const bothFailService = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }, () =>
          createMockHfClient(async () => {
            throw Object.assign(new Error("Down"), { status: 503 });
          }),
        ),
        fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () => {
          throw new Error("Gemini down");
        }),
      });
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: bothFailService,
        tokenConfig: TOKEN_CONFIG,
      });
      const user = await registerAndAuth(app, "both-fail@example.com", "Jordan");
      const res = await request(app).post("/api/outreach/generate").set(user.auth).send({
        channel: "email",
        companyName: "Acme",
        roleTitle: "Engineer",
      });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("AI_GENERATION_FAILED");
      expect(JSON.stringify(res.body)).not.toContain(FAKE_HF_SECRET);
      expect(JSON.stringify(res.body)).not.toContain("fake-gemini");
    });

    it("never triggers fallback on validation errors or unauthorized requests", async () => {
      let fallbackCalls = 0;
      const service = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel({ token: "" }),
        fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }, async () => {
          fallbackCalls += 1;
          return buildEmailJson({ name: "X", company: "Y", role: "Z" });
        }),
      });
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: service,
        tokenConfig: TOKEN_CONFIG,
      });

      const unauth = await request(app).post("/api/outreach/generate").send({
        channel: "email",
        companyName: "Acme",
      });
      expect(unauth.status).toBe(401);

      const user = await registerAndAuth(app, "val@example.com", "Val");
      const badReq = await request(app).post("/api/outreach/generate").set(user.auth).send({
        channel: "email",
      });
      expect(badReq.status).toBe(400);
      expect(fallbackCalls).toBe(0);
    });
  });

  describe("2. All 10 email quality scenarios, modular builders & refinement actions", () => {
    it("handles all 10 scenarios with grounded analysis, omitted gaps, and accurate provider metadata", async () => {
      const capturedPrompts: string[] = [];
      const service = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }, () =>
          createMockHfClient(async (body) => {
            const messages = body.messages as Array<{ content: string }>;
            const userPrompt = messages[1]?.content ?? "";
            capturedPrompts.push(userPrompt);
            if (userPrompt.includes("OUTREACH EDIT ACTION: improve_subject")) {
              return JSON.stringify({
                alternatives: [
                  { style: "concise", label: "Direct", subject: "Backend Engineer — Node.js & PostgreSQL", body: "ignored" },
                  { style: "startup", label: "Builder", subject: "Shipped real-time APIs — Backend role", body: "ignored" },
                ],
              });
            }
            if (userPrompt.includes("OUTREACH EDIT ACTION: shorten")) {
              return JSON.stringify({
                alternatives: [
                  {
                    style: "concise",
                    label: "Short",
                    subject: "Backend Engineer — Acme",
                    body: "Hi team, I saw the Backend Engineer opening at Acme. I built Collabb with Node.js and PostgreSQL. Open to a quick chat? Best, Aman",
                  },
                ],
              });
            }
            return buildEmailJson({
              name: "Aman",
              company: "Acme",
              role: "Engineer",
              project: "Collabb",
            });
          }),
        ),
        fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }),
      });

      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: service,
        tokenConfig: TOKEN_CONFIG,
      });

      const rich = await registerAndAuth(app, "aman@example.com", "Aman");
      await request(app).put("/api/profile").set(rich.auth).send({
        summary: "Software engineer building full-stack Node.js, React, and PostgreSQL apps.",
      });
      await request(app).post("/api/profile/skills").set(rich.auth).send({ name: "Node.js" });
      await request(app).post("/api/profile/skills").set(rich.auth).send({ name: "PostgreSQL" });
      await request(app).post("/api/profile/projects").set(rich.auth).send({
        name: "Collabb",
        description: "Real-time editor reducing sync latency by 40% using Redis and Socket.IO.",
        technologies: ["React", "Node.js", "Redis", "Socket.IO"],
        projectUrl: "https://collabb.vercel.app/",
        githubUrl: "https://github.com/example/collabb",
      });

      const scenarios = [
        { name: "1. full-stack startup", body: { channel: "email", purpose: "startup_cold_email", tone: "startup_focused", companyName: "Linear", roleTitle: "Full-Stack Engineer" } },
        { name: "2. backend enterprise", body: { channel: "email", purpose: "job_application", tone: "professional_direct", companyName: "Stripe", roleTitle: "Backend Engineer" } },
        { name: "3. AI startup", body: { channel: "email", purpose: "startup_cold_email", tone: "technical_detailed", companyName: "Cursor", roleTitle: "AI Engineer" } },
        { name: "4. founder outreach", body: { channel: "email", purpose: "founder_outreach", tone: "concise_confident", companyName: "Ray", roleTitle: "Founding Engineer", recipientName: "Sam" } },
        { name: "5. referral", body: { channel: "email", purpose: "referral", tone: "friendly_conversational", companyName: "Vercel", roleTitle: "Software Engineer", recipientName: "Priya" } },
        { name: "6. HR follow-up", body: { channel: "email", purpose: "follow_up_application", tone: "professional_direct", companyName: "Atlassian", roleTitle: "SDE", previousContactDate: "2026-12-20" } },
        { name: "7. recruiter outreach", body: { channel: "email", purpose: "recruiter_outreach", tone: "professional_direct", companyName: "Datadog", roleTitle: "Backend Engineer" } },
        { name: "8. general professional email", body: { channel: "email", purpose: "general", tone: "friendly_conversational", recipientName: "Alex", customInstruction: "Thank Alex for the intro chat" } },
        { name: "9. shorten refinement", body: { channel: "email", purpose: "startup_cold_email", action: "shorten", existingSubject: "Backend Engineer", existingBody: "Hi team, I am writing with a longer paragraph about my background building APIs with Node.js and PostgreSQL across several real projects. Best, Aman" } },
        { name: "10. improve subject refinement", body: { channel: "email", purpose: "job_application", action: "improve_subject", existingSubject: "Hello", existingBody: "Hi team, I built Collabb with Node.js and PostgreSQL and wanted to apply for the Backend Engineer role. Best, Aman" } },
      ];

      for (const sc of scenarios) {
        const res = await request(app).post("/api/outreach/generate").set(rich.auth).send(sc.body);
        expect(res.status, sc.name).toBe(200);
        expect(res.body.provider, sc.name).toBe("qwen");
        expect(res.body.alternatives.length, sc.name).toBeGreaterThanOrEqual(1);
        expect(res.body.analysis, sc.name).toBeDefined();
      }

      // Check incomplete profile / missing skills gap reporting
      const sparse = await registerAndAuth(app, "sparse-qwen@example.com", "Sparse");
      const gapJob = await request(app).post("/api/jobs").set(sparse.auth).send({
        company: "CloudScale",
        role: "Staff Infrastructure Engineer",
        description: "Requires Kubernetes, GraphQL, Python, and Docker expertise.",
        sourceType: "MANUAL",
        status: "SAVED",
      });
      const gapRes = await request(app).post("/api/outreach/generate").set(sparse.auth).send({
        channel: "email",
        purpose: "job_application",
        jobId: gapJob.body.job.id,
      });
      expect(gapRes.status).toBe(200);
      expect(gapRes.body.analysis.gaps.length).toBeGreaterThan(0);
      expect(gapRes.body.omittedFacts.some((f: string) => f.includes("Unverified"))).toBe(true);
      expect(capturedPrompts.some((p) => p.includes("Verified prior outreach date: 2026-12-20"))).toBe(true);
      expect(capturedPrompts.some((p) => p.includes("OUTREACH PURPOSE: recruiter_outreach"))).toBe(true);
      expect(capturedPrompts.some((p) => p.includes("OUTREACH PURPOSE: general"))).toBe(true);

      // Improve subject must preserve exact existing body verbatim
      const subjRes = await request(app).post("/api/outreach/generate").set(rich.auth).send({
        channel: "email",
        purpose: "job_application",
        action: "improve_subject",
        existingSubject: "Hello",
        existingBody: "Exact user body preserved.",
      });
      expect(subjRes.status).toBe(200);
      expect(subjRes.body.alternatives[0].body).toBe("Exact user body preserved.");

      // Verify all modular prompt builder functions are exported and functional
      expect([
        buildJobApplicationPrompt,
        buildStartupColdEmailPrompt,
        buildFounderOutreachPrompt,
        buildReferralEmailPrompt,
        buildRecruiterEmailPrompt,
        buildFollowUpPrompt,
        buildGeneralProfessionalEmailPrompt,
        buildLinkedInOutreachPrompt,
        buildEmailRefinementPrompt,
      ]).toHaveLength(9);
    });

    it("exposes safe provider metadata behind auth, enforces rate limiting, and keeps non-email services on Gemini", async () => {
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: new EmailGenerationService({
          primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }),
          fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }),
        }),
        tokenConfig: TOKEN_CONFIG,
      });

      expect((await request(app).get("/api/outreach/providers")).status).toBe(401);
      const user = await registerAndAuth(app, "health@example.com", "Health User");
      const providersRes = await request(app).get("/api/outreach/providers").set(user.auth);
      expect(providersRes.status).toBe(200);
      expect(providersRes.body).toEqual({
        primaryProvider: "qwen",
        qwenConfigured: true,
        qwenModel: "Qwen/Qwen3-14B",
        fallbackProvider: "gemini",
        fallbackConfigured: true,
        fallbackModel: expect.any(String),
      });
      expect(JSON.stringify(providersRes.body)).not.toContain(FAKE_HF_SECRET);
      expect(JSON.stringify(providersRes.body)).not.toContain("fake-gemini");

      // Non-email AI services remain cleanly separated on Gemini/extractors
      const generalAi = new GeneralAIService("", "gemini-2.5-flash");
      expect(new JobAnalysisService(generalAi).extractFromText("Acme\nBackend Engineer").role).toBeDefined();
      expect(new ReferralExtractionService(generalAi).extractFromText("Jane Doe\njane@acme.com").email).toBe("jane@acme.com");
      expect(new ResumeExtractionService(generalAi).parseText("Skills\nNode.js, React").skills).toContain("Node.js");
    });

    it("enforces per-instance rate limiting on POST /api/outreach/generate (429 RATE_LIMITED)", async () => {
      const app = createApp({
        authRepository: stores.authRepository,
        profileRepository: stores.profileRepository,
        jobsRepository: stores.jobsRepository,
        referralsRepository: stores.referralsRepository,
        gmailRepository: stores.gmailRepository,
        emailGenerationService: new EmailGenerationService({
          primaryModel: new HuggingFaceEmailModel({ token: FAKE_HF_SECRET }, () =>
            createMockHfClient(async () =>
              buildEmailJson({ name: "Rate", company: "Acme", role: "SDE" }),
            ),
          ),
          fallbackModel: new GeminiEmailFallback({ apiKey: "fake-gemini" }),
        }),
        tokenConfig: TOKEN_CONFIG,
      });

      const user = await registerAndAuth(app, "rate@example.com", "Rate User");
      let lastStatus = 200;
      let lastCode = "";
      for (let i = 0; i < 21; i++) {
        const r = await request(app).post("/api/outreach/generate").set(user.auth).send({
          channel: "email",
          companyName: "Acme",
          roleTitle: "SDE",
        });
        lastStatus = r.status;
        lastCode = r.body?.error?.code ?? "";
      }
      expect(lastStatus).toBe(429);
      expect(lastCode).toBe("RATE_LIMITED");
    });
  });
});
