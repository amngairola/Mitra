import {
  STRATEGY_STEP_LABELS,
  type StrategyExecutionSnapshot,
  type StrategyStepMetric,
  type StrategyStepName,
  type StrategyStepStatus,
} from "@applyflow/shared";

export interface StrategyTreeNodeModel {
  id: string;
  step?: StrategyStepName;
  kind: "step" | "parallel_group";
  label: string;
  shortLabel: string;
  status: StrategyStepStatus;
  statusLabel: string;
  statusDescription: string;
  summary: string | null;
  durationMs: number | null;
  provider: string | null;
  retryCount: number;
  message: string | null;
  error: string | null;
  expandable: boolean;
  children?: StrategyTreeNodeModel[];
}

const SHORT_LABELS: Record<StrategyStepName, string> = {
  jd_analysis: "Job Description Analysis",
  candidate_evidence: "Candidate Evidence Retrieval",
  skill_gap_analysis: "Skill Gap Analysis",
  project_selection: "Project Selection",
  email_generation: "Email Generation",
  referral_discovery: "Referral Discovery",
  follow_up_planning: "Follow-up Planning",
  final_review: "Final Review",
  human_approval: "Human Approval",
};

export function getStepStatusLabel(status: StrategyStepStatus): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "waiting_approval":
      return "Waiting for approval";
    case "pending":
    default:
      return "Waiting";
  }
}

export function getStepStatusDescription(status: StrategyStepStatus): string {
  switch (status) {
    case "running":
      return "This step is currently executing in the workflow.";
    case "completed":
      return "Completed using verified workflow data.";
    case "failed":
      return "This step encountered an error.";
    case "waiting_approval":
      return "Paused until you review and approve the generated draft.";
    case "pending":
    default:
      return "Waiting for preceding workflow steps to finish.";
  }
}

function getMetricMap(
  execution: StrategyExecutionSnapshot | null,
): Map<StrategyStepName, StrategyStepMetric> {
  const map = new Map<StrategyStepName, StrategyStepMetric>();
  for (const step of execution?.steps ?? []) {
    map.set(step.step, step);
  }
  return map;
}

function buildNodeSummary(
  step: StrategyStepName,
  status: StrategyStepStatus,
  execution: StrategyExecutionSnapshot | null,
): string | null {
  if (!execution) return null;
  if (status === "failed") return "Step encountered an issue — expand for details";
  if (status !== "completed" && status !== "waiting_approval") return null;

  switch (step) {
    case "jd_analysis": {
      const jd = execution.jdAnalysis;
      if (!jd) return null;
      return `${jd.requiredSkills.length} key skills · ${jd.responsibilities.length} responsibilities`;
    }
    case "candidate_evidence": {
      const ev = execution.candidateEvidence;
      if (!ev) return null;
      return `${ev.skills.length} skills · ${ev.projects.length} projects retrieved`;
    }
    case "skill_gap_analysis": {
      const gap = execution.skillGap;
      if (!gap) return null;
      return `${gap.strongMatches.length} matched · ${gap.missingRequirements.length} missing`;
    }
    case "project_selection": {
      const projects = execution.projectSelection;
      if (projects.length === 0) return "No specific project highlighted";
      return `Top pick: ${projects[0]!.title}${projects.length > 1 ? ` (+${projects.length - 1})` : ""}`;
    }
    case "email_generation": {
      const draft = execution.emailDraft;
      if (!draft) return null;
      return draft.provider === "qwen"
        ? "Drafted with Qwen3-14B"
        : draft.provider === "gemini"
          ? "Drafted with Gemini fallback"
          : "Grounded template ready";
    }
    case "referral_discovery": {
      const count = execution.referrals.length;
      if (count === 0) return "No matching contacts saved yet";
      return `${count} matching referral contact${count === 1 ? "" : "s"}`;
    }
    case "follow_up_planning": {
      const plan = execution.followUpPlan;
      if (!plan) return null;
      return `Recommended in +${plan.recommendedDaysAfter} days (${plan.recommendedDateLabel})`;
    }
    case "final_review": {
      const review = execution.finalReview;
      if (!review) return null;
      return review.factualityWarnings.length > 0
        ? `${review.factualityWarnings.length} quality note${review.factualityWarnings.length === 1 ? "" : "s"}`
        : "Quality and factuality checks passed";
    }
    case "human_approval": {
      const review = execution.finalReview;
      if (!review) return null;
      if (review.approvalStatus === "approved") return "Approved by you";
      if (review.approvalStatus === "rejected") return "Revision requested";
      return "Ready for your review in composer";
    }
    default:
      return null;
  }
}

function hasExpandableData(
  step: StrategyStepName,
  metric: StrategyStepMetric | undefined,
  execution: StrategyExecutionSnapshot | null,
): boolean {
  if (!execution || !metric) return false;
  if (metric.status === "failed" && metric.error) return true;
  if (metric.status !== "completed" && metric.status !== "waiting_approval") return false;

  switch (step) {
    case "jd_analysis":
      return Boolean(execution.jdAnalysis);
    case "candidate_evidence":
      return Boolean(execution.candidateEvidence);
    case "skill_gap_analysis":
      return Boolean(execution.skillGap);
    case "project_selection":
      return execution.projectSelection.length > 0;
    case "email_generation":
      return Boolean(execution.emailDraft);
    case "referral_discovery":
      return metric.status === "completed";
    case "follow_up_planning":
      return Boolean(execution.followUpPlan);
    case "final_review":
    case "human_approval":
      return Boolean(execution.finalReview);
    default:
      return false;
  }
}

function buildLeafNode(
  step: StrategyStepName,
  metricMap: Map<StrategyStepName, StrategyStepMetric>,
  execution: StrategyExecutionSnapshot | null,
): StrategyTreeNodeModel {
  const metric = metricMap.get(step);
  const status: StrategyStepStatus = metric?.status ?? "pending";
  return {
    id: step,
    step,
    kind: "step",
    label: STRATEGY_STEP_LABELS[step],
    shortLabel: SHORT_LABELS[step],
    status,
    statusLabel: getStepStatusLabel(status),
    statusDescription: getStepStatusDescription(status),
    summary: buildNodeSummary(step, status, execution),
    durationMs: metric?.durationMs ?? null,
    provider: metric?.provider ?? null,
    retryCount: metric?.retryCount ?? 0,
    message: metric?.message ?? null,
    error: metric?.error ?? null,
    expandable: hasExpandableData(step, metric, execution),
  };
}

function resolveParallelGroupStatus(
  emailNode: StrategyTreeNodeModel,
  referralNode: StrategyTreeNodeModel,
): StrategyStepStatus {
  const statuses = [emailNode.status, referralNode.status];
  if (statuses.some((s) => s === "running")) return "running";
  if (emailNode.status === "failed" && referralNode.status === "failed") return "failed";
  if (
    (emailNode.status === "completed" || emailNode.status === "failed") &&
    (referralNode.status === "completed" || referralNode.status === "failed")
  ) {
    return "completed";
  }
  if (statuses.some((s) => s === "completed")) return "running";
  return "pending";
}

export function buildStrategyTreeNodes(
  execution: StrategyExecutionSnapshot | null,
): StrategyTreeNodeModel[] {
  const metricMap = getMetricMap(execution);
  const emailNode = buildLeafNode("email_generation", metricMap, execution);
  const referralNode = buildLeafNode("referral_discovery", metricMap, execution);
  const parallelStatus = resolveParallelGroupStatus(emailNode, referralNode);

  return [
    buildLeafNode("jd_analysis", metricMap, execution),
    buildLeafNode("candidate_evidence", metricMap, execution),
    buildLeafNode("skill_gap_analysis", metricMap, execution),
    buildLeafNode("project_selection", metricMap, execution),
    {
      id: "parallel_outreach",
      kind: "parallel_group",
      label: "Parallel Execution",
      shortLabel: "Parallel Tasks",
      status: parallelStatus,
      statusLabel:
        parallelStatus === "running"
          ? "Running"
          : parallelStatus === "completed"
            ? "Completed"
            : parallelStatus === "failed"
              ? "Failed"
              : "Waiting",
      statusDescription: "Draft writing and referral lookup run side by side.",
      summary:
        parallelStatus === "running"
          ? "Drafting email & searching referrals simultaneously"
          : parallelStatus === "completed"
            ? "Both parallel tasks finished"
            : null,
      durationMs: null,
      provider: null,
      retryCount: 0,
      message: "Email generation & referral discovery execute concurrently",
      error: null,
      expandable: false,
      children: [emailNode, referralNode],
    },
    buildLeafNode("follow_up_planning", metricMap, execution),
    buildLeafNode("final_review", metricMap, execution),
    buildLeafNode("human_approval", metricMap, execution),
  ];
}
