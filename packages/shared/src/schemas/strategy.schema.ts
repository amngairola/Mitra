import { z } from "zod";
import { jobStatusSchema } from "./job.schema.js";
import {
  outreachActionSchema,
  outreachPurposeSchema,
  outreachToneSchema,
} from "./outreach.schema.js";

export const STRATEGY_STEP_ORDER = [
  "jd_analysis",
  "candidate_evidence",
  "skill_gap_analysis",
  "project_selection",
  "email_generation",
  "referral_discovery",
  "follow_up_planning",
  "final_review",
  "human_approval",
] as const;

export const strategyStepNameSchema = z.enum(STRATEGY_STEP_ORDER);
export type StrategyStepName = z.infer<typeof strategyStepNameSchema>;

export const STRATEGY_STEP_LABELS: Record<StrategyStepName, string> = {
  jd_analysis: "Analyzing Job Description",
  candidate_evidence: "Retrieving Candidate Evidence",
  skill_gap_analysis: "Running Skill & Gap Analysis",
  project_selection: "Selecting Relevant Projects",
  email_generation: "Drafting Application Email",
  referral_discovery: "Discovering Matching Referrals",
  follow_up_planning: "Planning Follow-Up Cadence",
  final_review: "Assembling Final Review",
  human_approval: "Awaiting Human Review & Approval",
};

export const strategyStepStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "failed",
  "waiting_approval",
]);
export type StrategyStepStatus = z.infer<typeof strategyStepStatusSchema>;

export const strategyExecutionStatusSchema = z.enum([
  "running",
  "waiting_approval",
  "completed",
  "rejected",
  "failed",
  "cancelled",
]);
export type StrategyExecutionStatus = z.infer<typeof strategyExecutionStatusSchema>;

export const strategyTokenUsageSchema = z.object({
  promptTokens: z.number().int().nonnegative().nullable(),
  completionTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
  estimatedCostUsd: z.number().nonnegative().nullable(),
});
export type StrategyTokenUsage = z.infer<typeof strategyTokenUsageSchema>;

export const strategyStepMetricSchema = z.object({
  step: strategyStepNameSchema,
  label: z.string(),
  status: strategyStepStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  retryCount: z.number().int().nonnegative(),
  toolCalls: z.array(z.string()),
  message: z.string().nullable(),
  error: z.string().nullable(),
  tokenUsage: strategyTokenUsageSchema.nullable(),
});
export type StrategyStepMetric = z.infer<typeof strategyStepMetricSchema>;

export const strategyJdAnalysisSchema = z.object({
  company: z.string(),
  role: z.string(),
  summary: z.string(),
  requiredSkills: z.array(z.string()),
  preferredSkills: z.array(z.string()),
  responsibilities: z.array(z.string()),
  experienceRequirements: z.array(z.string()),
  importantKeywords: z.array(z.string()),
  qualifications: z.array(z.string()),
  roleExpectations: z.array(z.string()),
  sourceFieldsUsed: z.array(z.string()),
  provider: z.string(),
  fallbackUsed: z.boolean(),
});
export type StrategyJdAnalysis = z.infer<typeof strategyJdAnalysisSchema>;

export const strategyCandidateEvidenceSchema = z.object({
  skills: z.array(z.string()),
  experiences: z.array(
    z.object({
      id: z.string(),
      role: z.string(),
      company: z.string(),
      duration: z.string().nullable(),
      matchedHighlights: z.array(z.string()),
    }),
  ),
  projects: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      techStack: z.array(z.string()),
      description: z.string(),
      liveUrl: z.string().nullable(),
      githubUrl: z.string().nullable(),
    }),
  ),
  education: z.array(
    z.object({
      degree: z.string(),
      institution: z.string(),
      year: z.string().nullable(),
    }),
  ),
  quantifiedAchievements: z.array(z.string()),
  hasResume: z.boolean(),
  relevantLinks: z.array(
    z.object({
      label: z.string(),
      url: z.string(),
      category: z.string(),
    }),
  ),
});
export type StrategyCandidateEvidence = z.infer<typeof strategyCandidateEvidenceSchema>;

export const strategySkillGapSchema = z.object({
  strongMatches: z.array(
    z.object({
      skill: z.string(),
      evidence: z.string(),
    }),
  ),
  partialMatches: z.array(
    z.object({
      skill: z.string(),
      relatedEvidence: z.string(),
      gapNote: z.string(),
    }),
  ),
  missingRequirements: z.array(
    z.object({
      requirement: z.string(),
      evidenceStatus: z.literal("missing_evidence"),
      recommendation: z.string(),
    }),
  ),
  matchRatio: z.number().min(0).max(1),
  readinessSummary: z.string(),
});
export type StrategySkillGap = z.infer<typeof strategySkillGapSchema>;

export const strategyProjectSelectionItemSchema = z.object({
  projectId: z.string(),
  title: z.string(),
  score: z.number(),
  matchedSkills: z.array(z.string()),
  reason: z.string(),
  suggestedBullets: z.array(z.string()),
  liveUrl: z.string().nullable(),
  githubUrl: z.string().nullable(),
});
export type StrategyProjectSelectionItem = z.infer<typeof strategyProjectSelectionItemSchema>;

export const strategyEmailDraftSchema = z.object({
  subject: z.string(),
  body: z.string(),
  tone: outreachToneSchema,
  purpose: outreachPurposeSchema,
  keyPointsUsed: z.array(z.string()),
  alternativeSubjectLines: z.array(z.string()),
  provider: z.enum(["qwen", "gemini", "deterministic"]),
  fallbackUsed: z.boolean(),
  fallbackReason: z.string().nullable(),
});
export type StrategyEmailDraft = z.infer<typeof strategyEmailDraftSchema>;

export const strategyReferralContactSchema = z.object({
  id: z.string(),
  name: z.string(),
  company: z.string(),
  designation: z.string().nullable(),
  email: z.string().nullable(),
  linkedinUrl: z.string().nullable(),
  relationship: z.string().nullable(),
  matchReason: z.string(),
  matchPriority: z.enum(["exact_company", "company_keyword"]),
  defaultPlacement: z.enum(["to", "cc", "none"]),
});
export type StrategyReferralContact = z.infer<typeof strategyReferralContactSchema>;

export const strategyFollowUpPlanSchema = z.object({
  recommendedDaysAfter: z.number().int().min(1).max(30),
  recommendedDateLabel: z.string(),
  channel: z.enum(["email", "linkedin"]),
  triggerCondition: z.string(),
  subject: z.string(),
  message: z.string(),
  checklist: z.array(z.string()),
});
export type StrategyFollowUpPlan = z.infer<typeof strategyFollowUpPlanSchema>;

export const strategyFinalReviewSchema = z.object({
  recipientEmail: z.string(),
  ccEmails: z.array(z.string()),
  bccEmails: z.array(z.string()),
  subject: z.string(),
  body: z.string(),
  selectedReferralIds: z.array(z.string()),
  recommendedApplicationStatus: jobStatusSchema,
  approvalStatus: z.enum(["pending_review", "approved", "rejected"]),
  reviewerNotes: z.string().nullable(),
  approvedAt: z.string().nullable(),
  factualityWarnings: z.array(z.string()),
});
export type StrategyFinalReview = z.infer<typeof strategyFinalReviewSchema>;

export const strategyExecutionSnapshotSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  company: z.string(),
  role: z.string(),
  status: strategyExecutionStatusSchema,
  currentStep: strategyStepNameSchema.nullable(),
  threadId: z.string(),
  jdAnalysis: strategyJdAnalysisSchema.nullable(),
  candidateEvidence: strategyCandidateEvidenceSchema.nullable(),
  skillGap: strategySkillGapSchema.nullable(),
  projectSelection: z.array(strategyProjectSelectionItemSchema),
  emailDraft: strategyEmailDraftSchema.nullable(),
  referrals: z.array(strategyReferralContactSchema),
  followUpPlan: strategyFollowUpPlanSchema.nullable(),
  finalReview: strategyFinalReviewSchema.nullable(),
  steps: z.array(strategyStepMetricSchema),
  totalDurationMs: z.number().int().nonnegative().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
});
export type StrategyExecutionSnapshot = z.infer<typeof strategyExecutionSnapshotSchema>;

export const startStrategyRequestSchema = z.object({
  jobId: z.string().trim().min(1, "Job selection is required").max(128),
  tone: outreachToneSchema.optional().default("professional_direct"),
  purpose: outreachPurposeSchema.optional().default("job_application"),
  customInstruction: z.string().trim().max(500).optional(),
  forceNew: z.boolean().optional().default(false),
});
export type StartStrategyRequest = z.infer<typeof startStrategyRequestSchema>;

export const approveStrategyRequestSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  recipientEmail: z.string().trim().max(320).optional(),
  ccEmails: z.array(z.string().trim().email()).max(15).optional(),
  bccEmails: z.array(z.string().trim().email()).max(15).optional(),
  subject: z.string().trim().min(1, "Email subject cannot be empty").max(220).optional(),
  body: z.string().trim().min(1, "Email body cannot be empty").max(8000).optional(),
  selectedReferralIds: z.array(z.string().trim().min(1)).max(20).optional(),
  updateJobStatus: jobStatusSchema.optional(),
  reviewerNotes: z.string().trim().max(1000).optional(),
});
export type ApproveStrategyRequest = z.infer<typeof approveStrategyRequestSchema>;

export const regenerateStrategyEmailRequestSchema = z.object({
  tone: outreachToneSchema.optional(),
  action: outreachActionSchema.optional().default("rewrite"),
  customInstruction: z.string().trim().max(500).optional(),
});
export type RegenerateStrategyEmailRequest = z.infer<typeof regenerateStrategyEmailRequestSchema>;

export const strategySseEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("execution_started"),
    executionId: z.string(),
    jobId: z.string(),
    company: z.string(),
    role: z.string(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("step_started"),
    executionId: z.string(),
    step: strategyStepNameSchema,
    label: z.string(),
    provider: z.string().nullable().optional(),
    retryCount: z.number().int().nonnegative().optional(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("step_progress"),
    executionId: z.string(),
    step: strategyStepNameSchema,
    message: z.string(),
    toolCall: z.string().optional(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("content_delta"),
    executionId: z.string(),
    step: strategyStepNameSchema,
    field: z.enum(["email_subject", "email_body", "follow_up"]),
    delta: z.string(),
    accumulated: z.string(),
    provider: z.string().nullable().optional(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("step_completed"),
    executionId: z.string(),
    step: strategyStepNameSchema,
    status: z.literal("completed"),
    durationMs: z.number().int().nonnegative(),
    provider: z.string().nullable().optional(),
    model: z.string().nullable().optional(),
    tokenUsage: strategyTokenUsageSchema.nullable().optional(),
    payload: z.record(z.string(), z.unknown()),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("step_failed"),
    executionId: z.string(),
    step: strategyStepNameSchema,
    error: z.string(),
    recoverable: z.boolean(),
    retryCount: z.number().int().nonnegative(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("approval_required"),
    executionId: z.string(),
    step: z.literal("human_approval"),
    finalReview: strategyFinalReviewSchema,
    snapshot: strategyExecutionSnapshotSchema,
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("execution_completed"),
    executionId: z.string(),
    status: strategyExecutionStatusSchema,
    snapshot: strategyExecutionSnapshotSchema,
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("execution_error"),
    executionId: z.string(),
    message: z.string(),
    code: z.string().optional(),
    recoverable: z.boolean(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal("heartbeat"),
    executionId: z.string(),
    timestamp: z.string(),
  }),
]);
export type StrategySseEvent = z.infer<typeof strategySseEventSchema>;
