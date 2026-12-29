import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { EmailGenerationService } from "../src/modules/ai/emailGenerationService.js";
import { GeminiEmailFallback } from "../src/modules/ai/geminiEmailFallback.js";
import {
  HuggingFaceEmailModel,
  type EmailModelClient,
} from "../src/modules/ai/huggingFaceEmailModel.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "v1-compose-access-secret-minimum-32-chars",
  refreshSecret: "v1-compose-refresh-secret-minimum-32-chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

function createStubEmailService(): EmailGenerationService {
  const client: EmailModelClient = {
    chat: {
      completions: {
        create: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  alternatives: [
                    {
                      style: "concise",
                      label: "Concise & Direct",
                      subject: "Fullstack Engineer at Acme Labs — Alice",
                      body: "Hi Acme Labs team, I saw the Fullstack Engineer opening and wanted to reach out directly. Recently I built Collabb using React, Node.js, and PostgreSQL, handling API design, state management, and deployment end-to-end. Would you be open to a brief conversation this week? Best, Alice",
                    },
                    {
                      style: "technical",
                      label: "Technical",
                      subject: "Engineering background for Fullstack Engineer",
                      body: "Hi team, the technical focus of the Fullstack Engineer role at Acme Labs matches what I have been building recently. With Collabb, I built scalable React and Node.js workflows backed by PostgreSQL with clean data modeling. Happy to walk through architecture details anytime. Best, Alice",
                    },
                    {
                      style: "startup",
                      label: "Startup-Focused",
                      subject: "Building for Acme Labs (Fullstack Engineer)",
                      body: "Hi Acme Labs team, I enjoy owning features from database design through UI delivery in fast-moving environments. My recent project Collabb demonstrates my end-to-end React, Node.js, and PostgreSQL delivery. If you need an engineer who ships cleanly, I would love to connect. Best, Alice",
                    },
                  ],
                }),
              },
            },
          ],
        }),
      },
    },
  };

  return new EmailGenerationService({
    primaryModel: new HuggingFaceEmailModel(
      {
        token: "hf_FAKE_V1_TEST_TOKEN",
        baseUrl: "https://router.huggingface.co/v1",
        model: "Qwen/Qwen3-14B",
        temperature: 0.7,
        maxTokens: 900,
        timeoutMs: 10000,
      },
      () => client,
    ),
    fallbackModel: new GeminiEmailFallback({ apiKey: "", model: "gemini-2.5-flash" }),
  });
}

describe("V1 AI Email Composer & Parallel Referral Suggestions", () => {
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(() => {
    stores = createInMemoryStores();
  });

  async function registerUser(app: ReturnType<typeof createApp>, email: string, name: string) {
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

  it("runs email generation and exact/prioritized company referral discovery in parallel with strict user isolation", async () => {
    const app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      emailGenerationService: createStubEmailService(),
      tokenConfig: TOKEN_CONFIG,
    });

    const alice = await registerUser(app, "alice-v1@example.com", "Alice");
    const bob = await registerUser(app, "bob-v1@example.com", "Bob");

    await request(app)
      .post("/api/profile/projects")
      .set(alice.auth)
      .send({
        name: "Collabb",
        description: "Real-time collaborative editor",
        technologies: ["React", "Node.js", "PostgreSQL"],
      });

    const jobRes = await request(app)
      .post("/api/jobs")
      .set(alice.auth)
      .send({
        company: "Acme Labs",
        role: "Fullstack Engineer",
        description: "Build React and Node.js products.",
        sourceType: "MANUAL",
      });
    const jobId = jobRes.body.job.id as string;

    // Seed Alice's referrals: exact match recruiter, exact match SWE, corporate suffix match, unrelated company
    await request(app).post("/api/referrals").set(alice.auth).send({
      name: "Bob Recruiter",
      company: "Acme Labs",
      designation: "Technical Recruiter",
      email: "recruiter@acmelabs.example",
      linkedinUrl: "https://www.linkedin.com/in/bob-recruiter",
      notes: "Met at career fair",
      sourceType: "MANUAL",
    });
    await request(app).post("/api/referrals").set(alice.auth).send({
      name: "Carol Engineer",
      company: "Acme Labs",
      designation: "Senior Fullstack Engineer",
      linkedinUrl: "https://www.linkedin.com/in/carol-eng",
      sourceType: "MANUAL",
    });
    await request(app).post("/api/referrals").set(alice.auth).send({
      name: "Dan Suffix",
      company: "Acme Technologies Pvt Ltd",
      designation: "Engineering Manager",
      email: "dan@acme.example",
      sourceType: "MANUAL",
    });
    await request(app).post("/api/referrals").set(alice.auth).send({
      name: "Other Co",
      company: "Zeta Corp",
      email: "other@zeta.example",
      sourceType: "MANUAL",
    });

    // Seed Bob's referral for the same company — must NEVER leak to Alice
    await request(app).post("/api/referrals").set(bob.auth).send({
      name: "Secret Bob Contact",
      company: "Acme Labs",
      email: "secret-bob@acmelabs.example",
      sourceType: "MANUAL",
    });

    const [emailRes, suggestionsRes] = await Promise.all([
      request(app).post("/api/outreach/generate").set(alice.auth).send({
        channel: "email",
        purpose: "job_application",
        jobId,
        companyName: "Acme Labs",
        roleTitle: "Fullstack Engineer",
      }),
      request(app)
        .get("/api/referrals/suggestions")
        .query({ company: "Acme Labs", role: "Fullstack Engineer", jobId })
        .set(alice.auth),
    ]);

    expect(emailRes.status).toBe(200);
    expect(emailRes.body.subject).toContain("Acme Labs");
    expect(emailRes.body.body).toContain("Collabb");
    expect(emailRes.body.recipientEmail).toBeNull();
    expect(emailRes.body.ccEmails).toEqual([]);
    expect(emailRes.body.bccEmails).toEqual([]);

    expect(suggestionsRes.status).toBe(200);
    const suggestions = suggestionsRes.body.suggestions as Array<{
      name: string;
      company: string;
      matchType: string;
      email: string | null;
      score: number;
    }>;
    expect(suggestions.map((s) => s.name)).toEqual([
      "Bob Recruiter",
      "Carol Engineer",
      "Dan Suffix",
    ]);
    expect(suggestions[0].matchType).toBe("exact_company");
    expect(suggestions[2].matchType).toBe("company_match");
    expect(suggestions.some((s) => s.name === "Secret Bob Contact")).toBe(false);
    expect(suggestions.some((s) => s.name === "Other Co")).toBe(false);

    // Works seamlessly without any Gmail connection configured
    const emptySuggestions = await request(app)
      .get("/api/referrals/suggestions")
      .query({ company: "Unknown Org" })
      .set(alice.auth);
    expect(emptySuggestions.status).toBe(200);
    expect(emptySuggestions.body.suggestions).toEqual([]);
  });
});
