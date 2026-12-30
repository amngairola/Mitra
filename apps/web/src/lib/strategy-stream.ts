import type { StrategyExecutionSnapshot, StrategySseEvent } from "@applyflow/shared";

/**
 * Incrementally parses SSE frames from a ReadableStream chunk buffer.
 */
export function extractSseFramesFromBuffer(buffer: string): {
  events: StrategySseEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const remainder = blocks.pop() ?? "";
  const events: StrategySseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) continue;
    try {
      const parsed = JSON.parse(dataLines.join("\n")) as StrategySseEvent;
      if (parsed && typeof parsed.type === "string") {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed SSE comment/ping chunks safely.
    }
  }

  return { events, remainder };
}

/**
 * Applies a streamed SSE event onto the client's progressive StrategyExecutionSnapshot.
 */
export function applyStrategySseEvent(
  prev: StrategyExecutionSnapshot | null,
  event: StrategySseEvent,
): StrategyExecutionSnapshot | null {
  if (event.type === "heartbeat") return prev;

  if (event.type === "approval_required" || event.type === "execution_completed") {
    return event.snapshot;
  }

  if (!prev) return prev;

  if (event.type === "step_started") {
    return {
      ...prev,
      status: "running",
      currentStep: event.step,
      updatedAt: event.timestamp,
      steps: prev.steps.map((s) =>
        s.step === event.step
          ? {
              ...s,
              status: "running",
              startedAt: event.timestamp,
              provider: event.provider ?? s.provider,
              retryCount: event.retryCount ?? s.retryCount,
              error: null,
            }
          : s,
      ),
    };
  }

  if (event.type === "step_progress") {
    return {
      ...prev,
      updatedAt: event.timestamp,
      steps: prev.steps.map((s) =>
        s.step === event.step
          ? {
              ...s,
              message: event.message,
              toolCalls:
                event.toolCall && !s.toolCalls.includes(event.toolCall)
                  ? [...s.toolCalls, event.toolCall]
                  : s.toolCalls,
            }
          : s,
      ),
    };
  }

  if (event.type === "step_completed") {
    const payload = event.payload ?? {};
    return {
      ...prev,
      updatedAt: event.timestamp,
      jdAnalysis:
        "jdAnalysis" in payload
          ? (payload.jdAnalysis as StrategyExecutionSnapshot["jdAnalysis"])
          : prev.jdAnalysis,
      candidateEvidence:
        "candidateEvidence" in payload
          ? (payload.candidateEvidence as StrategyExecutionSnapshot["candidateEvidence"])
          : prev.candidateEvidence,
      skillGap:
        "skillGap" in payload
          ? (payload.skillGap as StrategyExecutionSnapshot["skillGap"])
          : prev.skillGap,
      projectSelection:
        "projectSelection" in payload
          ? (payload.projectSelection as StrategyExecutionSnapshot["projectSelection"])
          : prev.projectSelection,
      emailDraft:
        "emailDraft" in payload
          ? (payload.emailDraft as StrategyExecutionSnapshot["emailDraft"])
          : prev.emailDraft,
      referrals:
        "referrals" in payload
          ? (payload.referrals as StrategyExecutionSnapshot["referrals"])
          : prev.referrals,
      followUpPlan:
        "followUpPlan" in payload
          ? (payload.followUpPlan as StrategyExecutionSnapshot["followUpPlan"])
          : prev.followUpPlan,
      finalReview:
        "finalReview" in payload
          ? (payload.finalReview as StrategyExecutionSnapshot["finalReview"])
          : prev.finalReview,
      steps: prev.steps.map((s) =>
        s.step === event.step
          ? {
              ...s,
              status: "completed",
              completedAt: event.timestamp,
              durationMs: event.durationMs,
              provider: event.provider ?? s.provider,
              model: event.model ?? s.model,
              tokenUsage: event.tokenUsage ?? s.tokenUsage,
              message: "Completed",
              error: null,
            }
          : s,
      ),
    };
  }

  if (event.type === "step_failed") {
    return {
      ...prev,
      updatedAt: event.timestamp,
      steps: prev.steps.map((s) =>
        s.step === event.step
          ? {
              ...s,
              status: event.recoverable ? "running" : "failed",
              retryCount: event.retryCount,
              error: event.error,
            }
          : s,
      ),
    };
  }

  if (event.type === "execution_error") {
    return {
      ...prev,
      status: "failed",
      errorMessage: event.message,
      updatedAt: event.timestamp,
    };
  }

  return prev;
}
