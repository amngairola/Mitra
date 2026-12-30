import fs from "node:fs";
import path from "node:path";
import {
  STRATEGY_STEP_LABELS,
  STRATEGY_STEP_ORDER,
  type StrategyExecutionSnapshot,
} from "@applyflow/shared";
import { describe, expect, it } from "vitest";
import {
  assignEmailToField,
  buildGmailComposeUrl,
  formatCompleteEmailForCopy,
} from "../src/lib/compose-helpers";
import {
  applyStrategySseEvent,
  extractSseFramesFromBuffer,
} from "../src/lib/strategy-stream";
import { buildStrategyTreeNodes } from "../src/lib/strategy-tree";

function createEmptySnapshot(): StrategyExecutionSnapshot {
  const now = "2026-12-30T06:00:00.000Z";
  return {
    id: "strat_test1",
    jobId: "job_1",
    company: "Acme Labs",
    role: "Backend Engineer",
    status: "running",
    currentStep: "jd_analysis",
    threadId: "thread_strat_test1",
    jdAnalysis: null,
    candidateEvidence: null,
    skillGap: null,
    projectSelection: [],
    emailDraft: null,
    referrals: [],
    followUpPlan: null,
    finalReview: null,
    steps: STRATEGY_STEP_ORDER.map((step) => ({
      step,
      label: STRATEGY_STEP_LABELS[step],
      status: "pending",
      startedAt: null,
      completedAt: null,
      durationMs: null,
      provider: null,
      model: null,
      retryCount: 0,
      toolCalls: [],
      message: null,
      error: null,
      tokenUsage: null,
    })),
    totalDurationMs: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

describe("Strategy Agent SSE Streaming & UI State Transitions", () => {
  it("parses incremental SSE chunks split across frame boundaries cleanly", () => {
    const chunk1 =
      'event: step_started\ndata: {"type":"step_started","executionId":"strat_1","step":"jd_analysis","label":"Analyzing Job Description","timestamp":"2026-12-30T06:00:00.000Z"}\n\n' +
      'event: content_delta\ndata: {"type":"content_delta","executionId":"strat_1","step":"email_generation"';
    const chunk2 =
      ',"field":"email_body","delta":"Hello","accumulated":"Hello","timestamp":"2026-12-30T06:00:01.000Z"}\n\n';

    const first = extractSseFramesFromBuffer(chunk1);
    expect(first.events).toHaveLength(1);
    expect(first.events[0]?.type).toBe("step_started");

    const second = extractSseFramesFromBuffer(first.remainder + chunk2);
    expect(second.events).toHaveLength(1);
    expect(second.events[0]?.type).toBe("content_delta");
    expect(second.remainder).toBe("");
  });

  it("progressively updates snapshot through step start, progress, failure/retry, and completion", () => {
    let snapshot: StrategyExecutionSnapshot | null = createEmptySnapshot();

    snapshot = applyStrategySseEvent(snapshot, {
      type: "step_started",
      executionId: "strat_test1",
      step: "jd_analysis",
      label: STRATEGY_STEP_LABELS.jd_analysis,
      provider: "gemini",
      retryCount: 0,
      timestamp: "2026-12-30T06:00:01.000Z",
    });
    expect(snapshot?.steps[0]?.status).toBe("running");

    snapshot = applyStrategySseEvent(snapshot, {
      type: "step_progress",
      executionId: "strat_test1",
      step: "jd_analysis",
      message: "Extracting skills",
      toolCall: "analyzeJobDescription",
      timestamp: "2026-12-30T06:00:01.200Z",
    });
    expect(snapshot?.steps[0]?.toolCalls).toContain("analyzeJobDescription");

    snapshot = applyStrategySseEvent(snapshot, {
      type: "step_failed",
      executionId: "strat_test1",
      step: "jd_analysis",
      error: "Transient timeout",
      recoverable: true,
      retryCount: 0,
      timestamp: "2026-12-30T06:00:01.500Z",
    });
    expect(snapshot?.steps[0]?.status).toBe("running");

    snapshot = applyStrategySseEvent(snapshot, {
      type: "step_completed",
      executionId: "strat_test1",
      step: "jd_analysis",
      status: "completed",
      durationMs: 420,
      provider: "deterministic",
      model: "deterministic-extractor",
      tokenUsage: null,
      payload: {
        jdAnalysis: {
          company: "Acme Labs",
          role: "Backend Engineer",
          summary: "Backend Engineer at Acme Labs.",
          requiredSkills: ["Node.js", "PostgreSQL"],
          preferredSkills: [],
          responsibilities: ["Build APIs"],
          experienceRequirements: ["2+ years"],
          importantKeywords: ["Node.js"],
          qualifications: [],
          roleExpectations: [],
          sourceFieldsUsed: ["company", "role", "description"],
          provider: "deterministic",
          fallbackUsed: false,
        },
      },
      timestamp: "2026-12-30T06:00:02.000Z",
    });

    expect(snapshot?.steps[0]?.status).toBe("completed");
    expect(snapshot?.steps[0]?.durationMs).toBe(420);
    expect(snapshot?.jdAnalysis?.requiredSkills).toEqual(["Node.js", "PostgreSQL"]);
  });

  it("supports referral To/CC/BCC assignment and external Gmail compose export without OAuth", () => {
    const assigned = assignEmailToField({
      email: "priya@acmelabs.example.com",
      targetField: "cc",
      to: "hiring@acmelabs.example.com",
      cc: "",
      bcc: "",
    });
    expect(assigned.to).toBe("hiring@acmelabs.example.com");
    expect(assigned.cc).toBe("priya@acmelabs.example.com");

    const gmailCompose = buildGmailComposeUrl({
      to: assigned.to,
      cc: ["priya@acmelabs.example.com"],
      bcc: [],
      subject: "Backend Engineer Application",
      body: "Hi team,\n\nApplying with my Collabb project.",
    });
    expect(gmailCompose.url).toContain("https://mail.google.com/mail/?view=cm");
    expect(gmailCompose.url).toContain("priya%40acmelabs.example.com");

    const copied = formatCompleteEmailForCopy({
      to: assigned.to,
      cc: "priya@acmelabs.example.com",
      bcc: "",
      subject: "Backend Engineer Application",
      body: "Hi team,\n\nApplying with my Collabb project.",
    });
    expect(copied).toContain("To: hiring@acmelabs.example.com");
    expect(copied).toContain("CC: priya@acmelabs.example.com");
  });

  it("verifies BFF proxy passes through text/event-stream without buffering", () => {
    const proxySource = fs.readFileSync(
      path.resolve(__dirname, "../src/app/backend/[...path]/route.ts"),
      "utf8",
    );
    expect(proxySource).toContain("text/event-stream");
    expect(proxySource).toContain("new NextResponse(backendResponse.body");
    expect(proxySource).toContain("x-accel-buffering");
  });

  it("models sequential and parallel LangGraph execution hierarchy accurately and preserves state on heartbeat", () => {
    let snapshot = createEmptySnapshot();

    // Heartbeat returns identical snapshot reference so UI avoids unnecessary re-renders
    const afterHeartbeat = applyStrategySseEvent(snapshot, {
      type: "heartbeat",
      executionId: snapshot.id,
      timestamp: "2026-12-30T06:00:00.500Z",
    });
    expect(afterHeartbeat).toBe(snapshot);

    snapshot = {
      ...snapshot,
      steps: snapshot.steps.map((s) =>
        s.step === "jd_analysis" ||
        s.step === "candidate_evidence" ||
        s.step === "skill_gap_analysis" ||
        s.step === "project_selection"
          ? { ...s, status: "completed", durationMs: 120 }
          : s.step === "email_generation"
            ? { ...s, status: "completed", durationMs: 410 }
            : s.step === "referral_discovery"
              ? { ...s, status: "running" }
              : s,
      ),
    };

    const treeWhileParallel = buildStrategyTreeNodes(snapshot);
    expect(treeWhileParallel.map((n) => n.id)).toEqual([
      "jd_analysis",
      "candidate_evidence",
      "skill_gap_analysis",
      "project_selection",
      "parallel_outreach",
      "follow_up_planning",
      "final_review",
      "human_approval",
    ]);

    const parallelGroup = treeWhileParallel.find((n) => n.id === "parallel_outreach");
    expect(parallelGroup?.status).toBe("running");
    expect(parallelGroup?.children?.[0]?.status).toBe("completed");
    expect(parallelGroup?.children?.[1]?.status).toBe("running");

    // Once referral_discovery completes (or fails independently), parallel branch completes
    snapshot = {
      ...snapshot,
      steps: snapshot.steps.map((s) =>
        s.step === "referral_discovery" ? { ...s, status: "failed", error: "Lookup failed" } : s,
      ),
    };
    const treeAfterParallel = buildStrategyTreeNodes(snapshot);
    const parallelDone = treeAfterParallel.find((n) => n.id === "parallel_outreach");
    expect(parallelDone?.status).toBe("completed");
    expect(parallelDone?.children?.[1]?.expandable).toBe(true);
  });

  it("removes standalone /strategy route and links while integrating Strategy Execution Tree into Generate Mail", () => {
    expect(fs.existsSync(path.resolve(__dirname, "../src/app/(app)/strategy/page.tsx"))).toBe(
      false,
    );

    const sidebar = fs.readFileSync(
      path.resolve(__dirname, "../src/components/layout/sidebar.tsx"),
      "utf8",
    );
    const jobCard = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/jobs/job-card.tsx"),
      "utf8",
    );
    const jobDetail = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/jobs/job-detail-view.tsx"),
      "utf8",
    );
    const composer = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/emails/email-composer.tsx"),
      "utf8",
    );

    expect(sidebar).not.toContain("/strategy");
    expect(sidebar).not.toContain("Strategy Agent");
    expect(jobCard).not.toContain("/strategy");
    expect(jobDetail).not.toContain("/strategy");
    expect(composer).toContain("Compose Application Email");
    expect(composer).toContain("StrategyExecutionTree");
    expect(composer).toContain("EmailGenerationInputPanel");
    expect(composer).toContain("ComposerReferralsSection");
    expect(composer).toContain("hasManualEditsRef");

    const treeComponent = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/emails/strategy-execution-tree.tsx"),
      "utf8",
    );
    expect(treeComponent).toContain("AI Workflow");
    expect(treeComponent).toContain("See how your application email is being prepared.");

    // Verify progressive node summaries & status labels on completed nodes
    const completedSnap = createEmptySnapshot();
    completedSnap.jdAnalysis = {
      company: "Acme Labs",
      role: "Backend Engineer",
      summary: "Backend Engineer at Acme Labs.",
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: [],
      responsibilities: ["Design APIs"],
      experienceRequirements: [],
      importantKeywords: [],
      qualifications: [],
      roleExpectations: [],
      sourceFieldsUsed: ["company"],
      provider: "deterministic",
      fallbackUsed: false,
    };
    completedSnap.steps = completedSnap.steps.map((s) =>
      s.step === "jd_analysis" ? { ...s, status: "completed", durationMs: 140 } : s,
    );
    const nodesWithSummary = buildStrategyTreeNodes(completedSnap);
    expect(nodesWithSummary[0]?.summary).toBe("2 key skills · 1 responsibilities");
    expect(nodesWithSummary[0]?.statusLabel).toBe("Completed");
    expect(nodesWithSummary[1]?.statusLabel).toBe("Waiting");
  });
});
