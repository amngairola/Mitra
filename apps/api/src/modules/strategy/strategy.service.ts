import crypto from "node:crypto";
import type {
  ApproveStrategyRequest,
  RegenerateStrategyEmailRequest,
  StartStrategyRequest,
  StrategyExecutionSnapshot,
  StrategySseEvent,
  StrategyStepMetric,
  StrategyStepName,
} from "@applyflow/shared";
import type {
  JobsRepository,
  ProfileRepository,
  ReferralsRepository,
  StrategyExecutionRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import {
  DefaultStrategyEmailStreamer,
  type StrategyEmailStreamer,
} from "../ai/strategyEmailStreamer.js";
import {
  createInitialStepMetrics,
  createStrategyGraph,
  type JdAnalyzerFn,
  type StrategyRuntimeHooks,
} from "./strategy.graph.js";

export interface StrategyServiceOptions {
  emailStreamer?: StrategyEmailStreamer;
  jdAnalyzer?: JdAnalyzerFn;
}

interface ActiveExecutionChannel {
  userId: string;
  abortController: AbortController;
  subscribers: Set<(event: StrategySseEvent) => void>;
  history: StrategySseEvent[];
  snapshot: StrategyExecutionSnapshot;
}

export function extractPrismaErrorCode(error: unknown): string | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
  ) {
    const code = (error as { code: string }).code;
    if (/^P\d{4}$/.test(code) || /^E?[0-9A-Z_]{4,}$/.test(code) && !(error instanceof AppError)) {
      return code;
    }
  }
  return null;
}

function logStrategyFailure(params: {
  endpoint: string;
  userId: string;
  jobId?: string | null;
  executionId?: string | null;
  stage: string;
  error: unknown;
}): void {
  const prismaCode = extractPrismaErrorCode(params.error);
  const errorCode = params.error instanceof AppError ? params.error.code : prismaCode;
  const safeMessage =
    params.error instanceof Error ? params.error.message.split("\n")[0] ?? "Error" : "Unknown error";
  console.error(
    `[strategy.error] endpoint=${params.endpoint} userId=${params.userId} jobId=${params.jobId ?? "none"} executionId=${params.executionId ?? "none"} stage=${params.stage} prismaCode=${prismaCode ?? "none"} errorCode=${errorCode ?? "none"} message=${safeMessage}`,
  );
}

export class StrategyService {
  private readonly channels = new Map<string, ActiveExecutionChannel>();
  private readonly startingLocks = new Map<string, Promise<StrategyExecutionSnapshot>>();
  private readonly emailStreamer: StrategyEmailStreamer;
  private readonly compiledGraph: ReturnType<typeof createStrategyGraph>;

  constructor(
    private readonly strategyRepo: StrategyExecutionRepository,
    private readonly jobsRepo: JobsRepository,
    private readonly profileRepo: ProfileRepository,
    private readonly referralsRepo: ReferralsRepository,
    options: StrategyServiceOptions = {},
  ) {
    this.emailStreamer = options.emailStreamer ?? new DefaultStrategyEmailStreamer();
    this.compiledGraph = createStrategyGraph(
      {
        profileRepo: this.profileRepo,
        jobsRepo: this.jobsRepo,
        referralsRepo: this.referralsRepo,
        emailStreamer: this.emailStreamer,
        jdAnalyzer: options.jdAnalyzer,
      },
      {
        getHooks: (executionId) => this.buildRuntimeHooks(executionId),
      },
    );
  }

  async startExecution(
    userId: string,
    input: StartStrategyRequest,
  ): Promise<StrategyExecutionSnapshot> {
    const lockKey = `${userId}:${input.jobId}`;
    const inflight = this.startingLocks.get(lockKey);
    if (inflight && !input.forceNew) {
      return inflight;
    }

    const startPromise = this.performStartExecution(userId, input);
    this.startingLocks.set(lockKey, startPromise);
    try {
      return await startPromise;
    } finally {
      if (this.startingLocks.get(lockKey) === startPromise) {
        this.startingLocks.delete(lockKey);
      }
    }
  }

  private async performStartExecution(
    userId: string,
    input: StartStrategyRequest,
  ): Promise<StrategyExecutionSnapshot> {
    let stage = "job_lookup";
    try {
      const job = await this.jobsRepo.findById(userId, input.jobId);
      if (!job) {
        throw new AppError(404, "JOB_NOT_FOUND", "Selected job application was not found");
      }

      stage = "active_execution_check";
      const existingActive = await this.strategyRepo.findActiveByUserAndJob(userId, input.jobId);
      if (existingActive) {
        if (!input.forceNew) {
          return existingActive.snapshot;
        }
        const existingChannel = this.channels.get(existingActive.id);
        if (existingChannel) {
          existingChannel.abortController.abort();
        }
        stage = "cancel_previous_execution";
        await this.strategyRepo.update(existingActive.id, userId, {
          status: "cancelled",
          snapshot: {
            ...existingActive.snapshot,
            status: "cancelled",
            updatedAt: new Date().toISOString(),
          },
        });
      }

      const executionId = `strat_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const threadId = `thread_${executionId}`;
      const nowIso = new Date().toISOString();

      const initialSnapshot: StrategyExecutionSnapshot = {
        id: executionId,
        jobId: job.id,
        company: job.company,
        role: job.role,
        status: "running",
        currentStep: "jd_analysis",
        threadId,
        jdAnalysis: null,
        candidateEvidence: null,
        skillGap: null,
        projectSelection: [],
        emailDraft: null,
        referrals: [],
        followUpPlan: null,
        finalReview: null,
        steps: createInitialStepMetrics(),
        totalDurationMs: null,
        errorMessage: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: null,
      };

      stage = "create_execution_record";
      await this.strategyRepo.create({
        id: executionId,
        userId,
        jobId: job.id,
        threadId,
        company: job.company,
        role: job.role,
        status: "running",
        currentStep: "jd_analysis",
        snapshot: initialSnapshot,
      });

      const channel: ActiveExecutionChannel = {
        userId,
        abortController: new AbortController(),
        subscribers: new Set(),
        history: [],
        snapshot: initialSnapshot,
      };
      this.channels.set(executionId, channel);

      this.emitToChannel(executionId, {
        type: "execution_started",
        executionId,
        jobId: job.id,
        company: job.company,
        role: job.role,
        timestamp: nowIso,
      });

      // Launch LangGraph execution asynchronously so HTTP POST returns immediately with executionId
      // and clients can subscribe cleanly over SSE (supporting page reloads and reconnects).
      void this.executeGraphInBackground(executionId, userId, job.id, threadId, input);

      return initialSnapshot;
    } catch (error) {
      logStrategyFailure({
        endpoint: "POST /api/strategy/executions",
        userId,
        jobId: input.jobId,
        stage,
        error,
      });
      throw error;
    }
  }

  async listExecutions(userId: string, jobId?: string): Promise<StrategyExecutionSnapshot[]> {
    try {
      const rows = await this.strategyRepo.listByUser(userId, 20, jobId);
      return rows.map((row) => this.channels.get(row.id)?.snapshot ?? row.snapshot);
    } catch (error) {
      logStrategyFailure({
        endpoint: "GET /api/strategy/executions",
        userId,
        jobId: jobId ?? null,
        stage: "list_executions",
        error,
      });
      throw error;
    }
  }

  async getExecution(userId: string, executionId: string): Promise<StrategyExecutionSnapshot> {
    try {
      const record = await this.strategyRepo.findByIdAndUser(executionId, userId);
      if (!record) {
        throw new AppError(404, "STRATEGY_NOT_FOUND", "Strategy execution was not found");
      }
      return this.channels.get(record.id)?.snapshot ?? record.snapshot;
    } catch (error) {
      logStrategyFailure({
        endpoint: "GET /api/strategy/executions/:executionId",
        userId,
        executionId,
        stage: "get_execution",
        error,
      });
      throw error;
    }
  }

  async subscribeToStream(
    userId: string,
    executionId: string,
    onEvent: (event: StrategySseEvent) => void,
  ): Promise<{ unsubscribe: () => void; initialSnapshot: StrategyExecutionSnapshot }> {
    const record = await this.strategyRepo.findByIdAndUser(executionId, userId);
    if (!record) {
      throw new AppError(404, "STRATEGY_NOT_FOUND", "Strategy execution was not found");
    }

    const channel = this.channels.get(executionId);
    if (!channel) {
      // Execution already finished or server restarted; replay current snapshot cleanly.
      const snapshot = record.snapshot;
      if (snapshot.status === "waiting_approval" && snapshot.finalReview) {
        onEvent({
          type: "approval_required",
          executionId,
          step: "human_approval",
          finalReview: snapshot.finalReview,
          snapshot,
          timestamp: new Date().toISOString(),
        });
      } else {
        onEvent({
          type: "execution_completed",
          executionId,
          status: snapshot.status,
          snapshot,
          timestamp: new Date().toISOString(),
        });
      }
      return { unsubscribe: () => undefined, initialSnapshot: snapshot };
    }

    for (const pastEvent of channel.history) {
      onEvent(pastEvent);
    }

    channel.subscribers.add(onEvent);

    return {
      initialSnapshot: channel.snapshot,
      unsubscribe: () => {
        channel.subscribers.delete(onEvent);
      },
    };
  }

  async approveExecution(
    userId: string,
    executionId: string,
    input: ApproveStrategyRequest,
  ): Promise<StrategyExecutionSnapshot> {
    const record = await this.strategyRepo.findByIdAndUser(executionId, userId);
    if (!record) {
      throw new AppError(404, "STRATEGY_NOT_FOUND", "Strategy execution was not found");
    }

    const channelSnapshot = this.channels.get(executionId)?.snapshot ?? record.snapshot;
    if (
      channelSnapshot.status !== "waiting_approval" &&
      channelSnapshot.status !== "completed" &&
      channelSnapshot.status !== "rejected"
    ) {
      throw new AppError(
        409,
        "STRATEGY_NOT_READY_FOR_REVIEW",
        "Strategy workflow has not reached human review yet",
      );
    }

    // Attempt LangGraph Command({ resume }) against the checkpointed thread.
    // If server restarted after checkpointing, fall back cleanly to persisted snapshot transition.
    try {
      await this.compiledGraph.graph.invoke(
        new this.compiledGraph.Command({ resume: input }),
        { configurable: { thread_id: record.threadId } },
      );
    } catch {
      // Checkpoint may be absent after process restart; continue with durable DB state update.
    }

    const nowIso = new Date().toISOString();
    const approved = input.decision === "approve";
    const existingReview = channelSnapshot.finalReview;
    const nextFinalReview = existingReview
      ? {
          ...existingReview,
          recipientEmail:
            input.recipientEmail !== undefined
              ? input.recipientEmail
              : existingReview.recipientEmail,
          ccEmails: input.ccEmails ?? existingReview.ccEmails,
          bccEmails: input.bccEmails ?? existingReview.bccEmails,
          subject: input.subject ?? existingReview.subject,
          body: input.body ?? existingReview.body,
          selectedReferralIds: input.selectedReferralIds ?? existingReview.selectedReferralIds,
          recommendedApplicationStatus:
            input.updateJobStatus ?? existingReview.recommendedApplicationStatus,
          approvalStatus: approved ? ("approved" as const) : ("rejected" as const),
          reviewerNotes: input.reviewerNotes ?? existingReview.reviewerNotes,
          approvedAt: approved ? nowIso : null,
        }
      : null;

    const updatedSteps = channelSnapshot.steps.map((stepMetric) =>
      stepMetric.step === "human_approval"
        ? {
            ...stepMetric,
            status: "completed" as const,
            completedAt: nowIso,
            durationMs:
              stepMetric.startedAt
                ? Math.max(0, Date.now() - new Date(stepMetric.startedAt).getTime())
                : 0,
            message: approved ? "Approved by user" : "Rejected by user",
          }
        : stepMetric,
    );

    const totalDurationMs = Math.max(
      0,
      Date.now() - new Date(channelSnapshot.createdAt).getTime(),
    );

    const nextSnapshot: StrategyExecutionSnapshot = {
      ...channelSnapshot,
      status: approved ? "completed" : "rejected",
      currentStep: "human_approval",
      finalReview: nextFinalReview,
      emailDraft:
        channelSnapshot.emailDraft && nextFinalReview
          ? {
              ...channelSnapshot.emailDraft,
              subject: nextFinalReview.subject,
              body: nextFinalReview.body,
            }
          : channelSnapshot.emailDraft,
      steps: updatedSteps,
      totalDurationMs,
      updatedAt: nowIso,
      completedAt: nowIso,
    };

    if (approved && input.updateJobStatus) {
      await this.jobsRepo.update(userId, record.jobId, {
        status: input.updateJobStatus,
      });
    }

    await this.strategyRepo.update(executionId, userId, {
      status: nextSnapshot.status,
      currentStep: "human_approval",
      snapshot: nextSnapshot,
      totalDurationMs,
      completedAt: new Date(nowIso),
    });

    const channel = this.channels.get(executionId);
    if (channel) {
      channel.snapshot = nextSnapshot;
    }

    this.emitToChannel(executionId, {
      type: "execution_completed",
      executionId,
      status: nextSnapshot.status,
      snapshot: nextSnapshot,
      timestamp: nowIso,
    });

    return nextSnapshot;
  }

  async regenerateEmail(
    userId: string,
    executionId: string,
    input: RegenerateStrategyEmailRequest,
  ): Promise<StrategyExecutionSnapshot> {
    const record = await this.strategyRepo.findByIdAndUser(executionId, userId);
    if (!record) {
      throw new AppError(404, "STRATEGY_NOT_FOUND", "Strategy execution was not found");
    }

    const currentSnapshot = this.channels.get(executionId)?.snapshot ?? record.snapshot;
    if (!currentSnapshot.jdAnalysis || !currentSnapshot.candidateEvidence) {
      throw new AppError(
        409,
        "STRATEGY_INCOMPLETE",
        "Wait for candidate evidence and JD analysis before regenerating the email",
      );
    }

    const tone = input.tone ?? currentSnapshot.emailDraft?.tone ?? "professional_direct";
    const systemPrompt = [
      "You are Mitraa's expert software-engineering career writer.",
      "Revise the job application email based on the requested action while staying 100% faithful to the candidate's verified evidence.",
      "Output ONLY:",
      "SUBJECT: <subject>",
      "---",
      "<body text>",
    ].join("\n");

    const userPrompt = [
      `Action: ${input.action ?? "rewrite"}`,
      `Target Tone: ${tone}`,
      `Company: ${currentSnapshot.company}`,
      `Role: ${currentSnapshot.role}`,
      input.customInstruction ? `Custom Instruction: ${input.customInstruction}` : null,
      `Existing Subject: ${currentSnapshot.finalReview?.subject ?? currentSnapshot.emailDraft?.subject ?? ""}`,
      `Existing Body:\n${currentSnapshot.finalReview?.body ?? currentSnapshot.emailDraft?.body ?? ""}`,
      `Strong Matched Skills: ${currentSnapshot.skillGap?.strongMatches.map((m) => m.skill).join(", ") ?? ""}`,
      `Selected Projects: ${currentSnapshot.projectSelection.map((p) => p.title).join(", ") || "None"}`,
    ]
      .filter((line): line is string => line !== null)
      .join("\n");

    const result = await this.emailStreamer.streamEmail({
      systemPrompt,
      userPrompt,
    });

    const lines = result.rawText.trim().split(/\r?\n/);
    let nextSubject = currentSnapshot.emailDraft?.subject ?? `Application: ${currentSnapshot.role}`;
    let startIdx = 0;
    if (lines[0] && /^subject\s*:/i.test(lines[0])) {
      nextSubject = lines[0].replace(/^subject\s*:/i, "").trim() || nextSubject;
      startIdx = 1;
      if (lines[startIdx]?.trim() === "---" || lines[startIdx]?.trim() === "") {
        startIdx += 1;
      }
    }
    const parsedBody = lines.slice(startIdx).join("\n").trim() || result.rawText.trim();
    const existingBody =
      currentSnapshot.finalReview?.body ?? currentSnapshot.emailDraft?.body ?? "";
    const nextBody =
      input.action === "improve_subject" && existingBody.trim() ? existingBody : parsedBody;
    const nowIso = new Date().toISOString();

    const nextSnapshot: StrategyExecutionSnapshot = {
      ...currentSnapshot,
      status: "waiting_approval",
      emailDraft: currentSnapshot.emailDraft
        ? {
            ...currentSnapshot.emailDraft,
            subject: nextSubject,
            body: nextBody,
            tone,
            provider: result.provider,
            fallbackUsed: result.fallbackUsed,
            fallbackReason: result.fallbackReason,
          }
        : null,
      finalReview: currentSnapshot.finalReview
        ? {
            ...currentSnapshot.finalReview,
            subject: nextSubject,
            body: nextBody,
            approvalStatus: "pending_review",
          }
        : null,
      updatedAt: nowIso,
    };

    await this.strategyRepo.update(executionId, userId, {
      status: "waiting_approval",
      snapshot: nextSnapshot,
    });

    const channel = this.channels.get(executionId);
    if (channel) {
      channel.snapshot = nextSnapshot;
    }

    return nextSnapshot;
  }

  private async executeGraphInBackground(
    executionId: string,
    userId: string,
    jobId: string,
    threadId: string,
    input: StartStrategyRequest,
  ): Promise<void> {
    const startMs = Date.now();
    try {
      const result = await this.compiledGraph.graph.invoke(
        {
          executionId,
          userId,
          jobId,
          tone: input.tone ?? "professional_direct",
          purpose: input.purpose ?? "job_application",
          customInstruction: input.customInstruction,
          job: null,
          careerContext: null,
          jdAnalysis: null,
          candidateEvidence: null,
          skillGap: null,
          projectSelection: [],
          emailDraft: null,
          referrals: [],
          followUpPlan: null,
          finalReview: null,
          approvalInput: null,
          approvalStatus: "pending_review",
        },
        { configurable: { thread_id: threadId } },
      );

      const channel = this.channels.get(executionId);
      const currentSnapshot = channel?.snapshot;
      if (!currentSnapshot) return;

      if (this.compiledGraph.isInterrupted(result)) {
        const nowIso = new Date().toISOString();
        const pausedSnapshot: StrategyExecutionSnapshot = {
          ...currentSnapshot,
          status: "waiting_approval",
          currentStep: "human_approval",
          updatedAt: nowIso,
        };
        if (channel) channel.snapshot = pausedSnapshot;

        await this.strategyRepo.update(executionId, userId, {
          status: "waiting_approval",
          currentStep: "human_approval",
          snapshot: pausedSnapshot,
        });

        if (pausedSnapshot.finalReview) {
          this.emitToChannel(executionId, {
            type: "approval_required",
            executionId,
            step: "human_approval",
            finalReview: pausedSnapshot.finalReview,
            snapshot: pausedSnapshot,
            timestamp: nowIso,
          });
        }
        return;
      }

      const nowIso = new Date().toISOString();
      const totalDurationMs = Math.max(0, Date.now() - startMs);
      const completedSnapshot: StrategyExecutionSnapshot = {
        ...currentSnapshot,
        status: "completed",
        totalDurationMs,
        updatedAt: nowIso,
        completedAt: nowIso,
      };
      if (channel) channel.snapshot = completedSnapshot;

      await this.strategyRepo.update(executionId, userId, {
        status: "completed",
        snapshot: completedSnapshot,
        totalDurationMs,
        completedAt: new Date(nowIso),
      });

      this.emitToChannel(executionId, {
        type: "execution_completed",
        executionId,
        status: "completed",
        snapshot: completedSnapshot,
        timestamp: nowIso,
      });
    } catch (error) {
      const channel = this.channels.get(executionId);
      if (!channel || channel.abortController.signal.aborted) return;

      const message =
        error instanceof AppError
          ? error.message
          : "Strategy execution encountered an unexpected error. Please retry.";
      const nowIso = new Date().toISOString();
      const totalDurationMs = Math.max(0, Date.now() - startMs);

      const failedSnapshot: StrategyExecutionSnapshot = {
        ...channel.snapshot,
        status: "failed",
        errorMessage: message,
        totalDurationMs,
        updatedAt: nowIso,
        completedAt: nowIso,
      };
      channel.snapshot = failedSnapshot;

      await this.strategyRepo
        .update(executionId, userId, {
          status: "failed",
          errorMessage: message,
          totalDurationMs,
          snapshot: failedSnapshot,
          completedAt: new Date(nowIso),
        })
        .catch((persistErr) => {
          logStrategyFailure({
            endpoint: "background:executeGraphInBackground",
            userId,
            jobId,
            executionId,
            stage: "persist_failed_snapshot",
            error: persistErr,
          });
        });

      this.emitToChannel(executionId, {
        type: "execution_error",
        executionId,
        message,
        code: error instanceof AppError ? error.code : "STRATEGY_EXECUTION_FAILED",
        recoverable: true,
        timestamp: nowIso,
      });
    }
  }

  private buildRuntimeHooks(executionId: string): StrategyRuntimeHooks | undefined {
    const channel = this.channels.get(executionId);
    if (!channel) return undefined;

    return {
      signal: channel.abortController.signal,
      emit: (event) => {
        this.emitToChannel(executionId, event);
      },
      updateStepMetric: async (step: StrategyStepName, patch: Partial<StrategyStepMetric>) => {
        const nowIso = new Date().toISOString();
        const nextSteps = channel.snapshot.steps.map((item) =>
          item.step === step ? { ...item, ...patch } : item,
        );
        channel.snapshot = {
          ...channel.snapshot,
          currentStep: step,
          steps: nextSteps,
          updatedAt: nowIso,
        };
        if (patch.status === "completed" || patch.status === "failed" || patch.status === "waiting_approval") {
          await this.strategyRepo.update(executionId, channel.userId, {
            currentStep: step,
            snapshot: channel.snapshot,
          });
        }
      },
      persistPartialSnapshot: async (patch: Partial<StrategyExecutionSnapshot>) => {
        const nowIso = new Date().toISOString();
        channel.snapshot = {
          ...channel.snapshot,
          ...patch,
          updatedAt: nowIso,
        };
        await this.strategyRepo.update(executionId, channel.userId, {
          snapshot: channel.snapshot,
        });
      },
    };
  }

  private emitToChannel(executionId: string, event: StrategySseEvent): void {
    const channel = this.channels.get(executionId);
    if (!channel) return;

    // Avoid storing high-frequency delta events unboundedly in history, keep milestones & compact tail
    if (event.type !== "heartbeat") {
      channel.history.push(event);
      if (channel.history.length > 250) {
        channel.history.shift();
      }
    }

    for (const subscriber of channel.subscribers) {
      try {
        subscriber(event);
      } catch {
        // Ignore closed stream subscriber errors cleanly.
      }
    }
  }
}
