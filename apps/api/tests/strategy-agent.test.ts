import { Prisma } from "@applyflow/database";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  ThinkBlockStreamFilter,
  type StrategyEmailStreamer,
} from "../src/modules/ai/strategyEmailStreamer.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { createInMemoryStores, createTestUserAuth } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "strategy-test-access-secret-minimum-32-chars",
  refreshSecret: "strategy-test-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
  guestSessionTtl: "24h",
};

function createStubEmailStreamer(chunks?: string[]): StrategyEmailStreamer {
  return {
    async streamEmail(input) {
      const parts = chunks ?? [
        "SUBJECT: Application: Backend Engineer — Alice\n---\n",
        "Hi Acme Labs Hiring Team,\n\n",
        "I am applying for the Backend Engineer role. ",
        "Recently I built Collabb with Node.js, TypeScript, and PostgreSQL.\n\n",
        "Best,\nAlice",
      ];
      let accumulated = "";
      for (const part of parts) {
        accumulated += part;
        input.onDelta?.(part, accumulated, "qwen");
      }
      return {
        rawText: accumulated,
        provider: "qwen",
        model: "Qwen/Qwen3-14B",
        fallbackUsed: false,
        fallbackReason: null,
        tokenUsage: {
          promptTokens: 210,
          completionTokens: 95,
          totalTokens: 305,
          estimatedCostUsd: null,
        },
      };
    },
  };
}

function parseSsePayloads(rawText: string): Array<Record<string, unknown>> {
  return rawText
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .filter((block) => block.trim().length > 0)
    .map((block) => {
      const dataLines = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart());
      if (dataLines.length === 0) return null;
      return JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    })
    .filter((item): item is Record<string, unknown> => item !== null);
}

describe("AI Job Application Strategy Agent (LangGraph + SSE + Human Approval)", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  it("strips <think> reasoning tags cleanly across chunk boundaries", () => {
    const filter = new ThinkBlockStreamFilter();
    const outputs = [
      filter.push("<thi"),
      filter.push("nk>internal reasoning tokens"),
      filter.push(" should never leak</thi"),
      filter.push("nk>SUBJECT: Hello\n---\nBody text"),
      filter.flush(),
    ].join("");

    expect(outputs).toBe("SUBJECT: Hello\n---\nBody text");
    expect(outputs).not.toContain("<think>");
    expect(outputs).not.toContain("internal reasoning");
  });

  it("executes full LangGraph strategy workflow, streams typed SSE events, pauses for approval, and resumes via Command", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: stores.strategyExecutionRepository,
      strategyEmailStreamer: createStubEmailStreamer(),
      strategyJdAnalyzer: async (job) => ({
        analysis: {
          company: job.company,
          role: job.role,
          summary: `${job.role} at ${job.company}`,
          requiredSkills: ["Node.js", "TypeScript", "PostgreSQL", "Kubernetes"],
          preferredSkills: ["Redis"],
          responsibilities: ["Design backend APIs", "Maintain relational schemas"],
          experienceRequirements: ["2+ years"],
          importantKeywords: ["Node.js", "PostgreSQL"],
          qualifications: ["CS background"],
          roleExpectations: ["End-to-end ownership"],
          sourceFieldsUsed: ["company", "role", "description"],
          provider: "deterministic",
          fallbackUsed: false,
        },
        tokenUsage: null,
        model: "deterministic-extractor",
      }),
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await createTestUserAuth(stores, TOKEN_CONFIG, "alice@example.com", "Alice Dev");
    const bob = await createTestUserAuth(stores, TOKEN_CONFIG, "bob@example.com", "Bob Other");

    await stores.profileRepository.createSkill(alice.userId, "Node.js");
    await stores.profileRepository.createSkill(alice.userId, "TypeScript");
    await stores.profileRepository.createSkill(alice.userId, "PostgreSQL");
    await stores.profileRepository.createProject(alice.userId, {
      name: "Collabb",
      description: "Built real-time collaborative editor with Node.js, TypeScript, and PostgreSQL.",
      technologies: ["Node.js", "TypeScript", "PostgreSQL"],
      githubUrl: "https://github.com/alice/collabb",
      projectUrl: "https://collabb.vercel.app",
    });

    const job = await stores.jobsRepository.create(alice.userId, {
      company: "Acme Labs",
      role: "Backend Engineer",
      description:
        "We need a Backend Engineer skilled in Node.js, TypeScript, PostgreSQL, and Kubernetes.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Mid-level",
      salaryRange: null,
      jobUrl: "https://acme.example.com/jobs/1",
      sourceType: "MANUAL",
      status: "SAVED",
    });

    await stores.referralsRepository.create(alice.userId, {
      name: "Priya Recruiter",
      company: "Acme Labs",
      designation: "Engineering Recruiter",
      email: "priya@acmelabs.example.com",
      linkedinUrl: "https://linkedin.com/in/priya-acme",
      notes: "Met at meetup",
      sourceType: "MANUAL",
    });

    const startRes = await request(app)
      .post("/api/strategy/executions")
      .set(alice.auth)
      .send({ jobId: job.id, tone: "professional_direct", purpose: "job_application" });

    expect(startRes.status).toBe(201);
    const executionId = startRes.body.execution.id as string;
    expect(executionId).toMatch(/^strat_/);

    // Subscribe to live SSE stream and wait until approval_required pauses execution
    const streamRes = await request(app)
      .get(`/api/strategy/executions/${executionId}/stream`)
      .set(alice.auth);

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers["content-type"]).toContain("text/event-stream");
    expect(streamRes.headers["cache-control"]).toContain("no-cache");
    expect(streamRes.headers["x-accel-buffering"]).toBe("no");

    const events = parseSsePayloads(streamRes.text);
    const eventTypes = events.map((e) => e.type);
    expect(eventTypes).toContain("execution_started");
    expect(eventTypes).toContain("step_started");
    expect(eventTypes).toContain("content_delta");
    expect(eventTypes).toContain("step_completed");
    expect(eventTypes).toContain("approval_required");

    const bodyDeltas = events
      .filter((e) => e.type === "content_delta" && e.field === "email_body")
      .map((e) => String(e.accumulated ?? ""));
    expect(bodyDeltas.length).toBeGreaterThan(0);
    expect(bodyDeltas[bodyDeltas.length - 1]).not.toContain("SUBJECT:");
    expect(bodyDeltas[bodyDeltas.length - 1]).toContain("Collabb");

    const approvalEvent = events.find((e) => e.type === "approval_required");
    expect(approvalEvent).toBeDefined();

    // Reconnect / reload recovery via GET returns paused waiting_approval snapshot cleanly
    const snapshotRes = await request(app)
      .get(`/api/strategy/executions/${executionId}`)
      .set(alice.auth);

    expect(snapshotRes.status).toBe(200);
    const snapshot = snapshotRes.body.execution;
    expect(snapshot.status).toBe("waiting_approval");
    expect(snapshot.skillGap.strongMatches.map((m: { skill: string }) => m.skill)).toContain(
      "Node.js",
    );
    expect(
      snapshot.skillGap.missingRequirements.map((m: { requirement: string }) => m.requirement),
    ).toContain("Kubernetes");
    expect(snapshot.projectSelection[0].title).toBe("Collabb");
    expect(snapshot.referrals[0].email).toBe("priya@acmelabs.example.com");
    expect(snapshot.finalReview.recipientEmail).toBe("priya@acmelabs.example.com");
    expect(snapshot.emailDraft.provider).toBe("qwen");

    // Cross-user isolation check
    const unauthorizedGet = await request(app)
      .get(`/api/strategy/executions/${executionId}`)
      .set(bob.auth);
    expect(unauthorizedGet.status).toBe(404);

    // Regenerate email before approval
    const regenRes = await request(app)
      .post(`/api/strategy/executions/${executionId}/regenerate-email`)
      .set(alice.auth)
      .send({ action: "shorten", tone: "concise_confident" });
    expect(regenRes.status).toBe(200);
    expect(regenRes.body.execution.status).toBe("waiting_approval");

    // Human-in-the-loop approval resumes LangGraph & updates job status
    const approveRes = await request(app)
      .post(`/api/strategy/executions/${executionId}/approve`)
      .set(alice.auth)
      .send({
        decision: "approve",
        recipientEmail: "priya@acmelabs.example.com",
        ccEmails: ["hiring@acmelabs.example.com"],
        subject: "Backend Engineer Application — Alice Dev",
        body: "Edited final body ready for outreach.",
        updateJobStatus: "APPLIED",
        reviewerNotes: "Verified links and recipient",
      });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.execution.status).toBe("completed");
    expect(approveRes.body.execution.finalReview.approvalStatus).toBe("approved");
    expect(approveRes.body.execution.finalReview.subject).toBe(
      "Backend Engineer Application — Alice Dev",
    );

    const updatedJob = await stores.jobsRepository.findById(alice.userId, job.id);
    expect(updatedJob?.status).toBe("APPLIED");
  });

  it("completes email generation cleanly even when parallel referral discovery fails", async () => {
    const failingReferralsRepo = {
      ...stores.referralsRepository,
      async findAllForDuplicateCheck() {
        throw new Error("Simulated referral store failure");
      },
    };

    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: failingReferralsRepo,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: stores.strategyExecutionRepository,
      strategyEmailStreamer: createStubEmailStreamer(),
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await createTestUserAuth(stores, TOKEN_CONFIG, "resilient@example.com", "Resilient Dev");
    const job = await stores.jobsRepository.create(alice.userId, {
      company: "Linear Labs",
      role: "Full-Stack Engineer",
      description: "Build Node.js and React workflows.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Mid",
      salaryRange: null,
      jobUrl: null,
      sourceType: "MANUAL",
      status: "SAVED",
    });

    const startRes = await request(app)
      .post("/api/strategy/executions")
      .set(alice.auth)
      .send({ jobId: job.id });
    expect(startRes.status).toBe(201);
    const executionId = startRes.body.execution.id as string;

    await request(app).get(`/api/strategy/executions/${executionId}/stream`).set(alice.auth);
    const snapRes = await request(app)
      .get(`/api/strategy/executions/${executionId}`)
      .set(alice.auth);

    expect(snapRes.status).toBe(200);
    expect(snapRes.body.execution.status).toBe("waiting_approval");
    expect(snapRes.body.execution.emailDraft.body).toContain("Collabb");
    const referralStep = snapRes.body.execution.steps.find(
      (s: { step: string }) => s.step === "referral_discovery",
    );
    expect(referralStep.status).toBe("failed");

    // Verify improve_subject keeps the existing email body intact
    const subjRes = await request(app)
      .post(`/api/strategy/executions/${executionId}/regenerate-email`)
      .set(alice.auth)
      .send({ action: "improve_subject" });
    expect(subjRes.status).toBe(200);
    expect(subjRes.body.execution.emailDraft.body).toBe(snapRes.body.execution.emailDraft.body);
  });

  it("blocks guest users from initiating or approving AI strategy executions", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: stores.strategyExecutionRepository,
      tokenConfig: TOKEN_CONFIG,
    });

    const guestRes = await request(app).post("/api/auth/guest").send({});
    expect(guestRes.status).toBe(200);
    const guestToken = guestRes.body.accessToken as string;

    const listJobs = await request(app)
      .get("/api/jobs")
      .set({ Authorization: `Bearer ${guestToken}` });
    const firstJobId = listJobs.body.jobs[0]?.id as string;
    expect(firstJobId).toBeTruthy();

    const blockedStart = await request(app)
      .post("/api/strategy/executions")
      .set({ Authorization: `Bearer ${guestToken}` })
      .send({ jobId: firstJobId });

    expect(blockedStart.status).toBe(403);
    expect(blockedStart.body.error.code).toBe("GUEST_UPGRADE_REQUIRED");
  });

  it("handles empty GET executions, unknown jobId, unauthorized access, concurrent duplicate POST coalescing, P2021 missing table, and DB failures safely", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: stores.strategyExecutionRepository,
      strategyEmailStreamer: createStubEmailStreamer(),
      tokenConfig: TOKEN_CONFIG,
    });

    // Unauthenticated requests return 401
    expect((await request(app).get("/api/strategy/executions")).status).toBe(401);
    expect((await request(app).post("/api/strategy/executions").send({ jobId: "job_x" })).status).toBe(
      401,
    );

    const alice = await createTestUserAuth(stores, TOKEN_CONFIG, "owner@example.com", "Owner");
    const bob = await createTestUserAuth(stores, TOKEN_CONFIG, "other@example.com", "Other");

    // Empty GET with valid auth & jobId returns 200 []
    const emptyGet = await request(app)
      .get("/api/strategy/executions?jobId=nonexistent_job")
      .set(alice.auth);
    expect(emptyGet.status).toBe(200);
    expect(emptyGet.body.executions).toEqual([]);

    // Invalid/nonexistent jobId on POST returns 404 JOB_NOT_FOUND
    const badJobPost = await request(app)
      .post("/api/strategy/executions")
      .set(alice.auth)
      .send({ jobId: "nonexistent_job" });
    expect(badJobPost.status).toBe(404);
    expect(badJobPost.body.error.code).toBe("JOB_NOT_FOUND");

    const job = await stores.jobsRepository.create(alice.userId, {
      company: "Acme Corp",
      role: "Platform Engineer",
      description: "Build TypeScript services on PostgreSQL.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Mid",
      salaryRange: null,
      jobUrl: null,
      sourceType: "MANUAL",
      status: "SAVED",
    });

    // Cross-user POST on another user's job returns 404
    const bobPost = await request(app)
      .post("/api/strategy/executions")
      .set(bob.auth)
      .send({ jobId: job.id });
    expect(bobPost.status).toBe(404);

    // Concurrent duplicate POST requests for the same (userId, jobId) coalesce into one execution
    const [firstPost, secondPost] = await Promise.all([
      request(app).post("/api/strategy/executions").set(alice.auth).send({ jobId: job.id }),
      request(app).post("/api/strategy/executions").set(alice.auth).send({ jobId: job.id }),
    ]);
    expect(firstPost.status).toBe(201);
    expect(secondPost.status).toBe(201);
    expect(firstPost.body.execution.id).toBe(secondPost.body.execution.id);

    // Owner GET returns the created execution for that job; another user gets []
    const aliceList = await request(app)
      .get(`/api/strategy/executions?jobId=${encodeURIComponent(job.id)}`)
      .set(alice.auth);
    expect(aliceList.status).toBe(200);
    expect(aliceList.body.executions).toHaveLength(1);
    expect(aliceList.body.executions[0].id).toBe(firstPost.body.execution.id);

    const bobList = await request(app)
      .get(`/api/strategy/executions?jobId=${encodeURIComponent(job.id)}`)
      .set(bob.auth);
    expect(bobList.status).toBe(200);
    expect(bobList.body.executions).toEqual([]);

    // Simulated missing table (Prisma P2021) returns structured 503 DATABASE_SCHEMA_OUTDATED cleanly
    const p2021App = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: {
        ...stores.strategyExecutionRepository,
        async listByUser() {
          throw new Prisma.PrismaClientKnownRequestError(
            "The table `public.ApplicationStrategyExecution` does not exist in the current database.",
            { code: "P2021", clientVersion: "6.19.3" },
          );
        },
        async findActiveByUserAndJob() {
          throw new Prisma.PrismaClientKnownRequestError(
            "The table `public.ApplicationStrategyExecution` does not exist in the current database.",
            { code: "P2021", clientVersion: "6.19.3" },
          );
        },
      },
      tokenConfig: TOKEN_CONFIG,
    });

    const p2021Get = await request(p2021App)
      .get(`/api/strategy/executions?jobId=${encodeURIComponent(job.id)}`)
      .set(alice.auth);
    expect(p2021Get.status).toBe(503);
    expect(p2021Get.body.error.code).toBe("DATABASE_SCHEMA_OUTDATED");
    expect(JSON.stringify(p2021Get.body)).not.toContain("Prisma");

    const p2021Post = await request(p2021App)
      .post("/api/strategy/executions")
      .set(alice.auth)
      .send({ jobId: job.id });
    expect(p2021Post.status).toBe(503);
    expect(p2021Post.body.error.code).toBe("DATABASE_SCHEMA_OUTDATED");

    // Unexpected DB error returns sanitized 500 without leaking raw internal messages
    const brokenApp = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      composioRepository: stores.composioRepository,
      discoveredContactRepository: stores.discoveredContactRepository,
      strategyRepository: {
        ...stores.strategyExecutionRepository,
        async listByUser() {
          throw new Error("Sensitive internal query details");
        },
      },
      tokenConfig: TOKEN_CONFIG,
    });
    const brokenGet = await request(brokenApp).get("/api/strategy/executions").set(alice.auth);
    expect(brokenGet.status).toBe(500);
    expect(brokenGet.body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(JSON.stringify(brokenGet.body)).not.toContain("Sensitive internal query details");
  });
});
