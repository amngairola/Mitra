import { z } from "zod";

export const outreachChannelSchema = z.enum(["email", "linkedin"]);
export type OutreachChannel = z.infer<typeof outreachChannelSchema>;

export const emailOutreachModeSchema = z.enum(["standard", "short", "project_focused"]);
export type EmailOutreachMode = z.infer<typeof emailOutreachModeSchema>;

export const linkedinOutreachModeSchema = z.enum([
  "connection",
  "message_after_connecting",
  "direct_referral",
  "follow_up",
  "follow_up_no_response",
]);
export type LinkedInOutreachMode = z.infer<typeof linkedinOutreachModeSchema>;

export const outreachPurposeSchema = z.enum([
  "startup_cold_email",
  "job_application",
  "recruiter_outreach",
  "founder_outreach",
  "referral",
  "follow_up_application",
  "follow_up_assessment",
  "general",
]);
export type OutreachPurpose = z.infer<typeof outreachPurposeSchema>;

export const outreachToneSchema = z.enum([
  "professional_direct",
  "friendly_conversational",
  "technical_detailed",
  "startup_focused",
  "concise_confident",
]);
export type OutreachTone = z.infer<typeof outreachToneSchema>;

export const outreachActionSchema = z.enum([
  "generate",
  "rewrite",
  "shorten",
  "expand",
  "make_technical",
  "make_conversational",
  "improve_subject",
]);
export type OutreachAction = z.infer<typeof outreachActionSchema>;

export const emailProviderSchema = z.enum(["qwen", "gemini"]);
export type EmailProvider = z.infer<typeof emailProviderSchema>;

export const emailFallbackReasonSchema = z.enum([
  "missing_hf_token",
  "invalid_hf_token",
  "model_unavailable",
  "rate_limited",
  "timeout",
  "provider_error",
  "malformed_output",
]);
export type EmailFallbackReason = z.infer<typeof emailFallbackReasonSchema>;

export const outreachModeSchema = z.union([emailOutreachModeSchema, linkedinOutreachModeSchema]);
export type OutreachMode = z.infer<typeof outreachModeSchema>;

export const outreachAlternativeStyleSchema = z.enum([
  "concise",
  "technical",
  "startup",
  "project_focused",
  "friendly",
]);
export type OutreachAlternativeStyle = z.infer<typeof outreachAlternativeStyleSchema>;

export const generateOutreachRequestSchema = z
  .object({
    channel: outreachChannelSchema,
    purpose: outreachPurposeSchema.optional(),
    mode: outreachModeSchema.optional(),
    tone: outreachToneSchema.optional(),
    action: outreachActionSchema.optional().default("generate"),
    contactId: z.string().trim().min(1).max(128).nullable().optional(),
    jobId: z.string().trim().min(1).max(128).nullable().optional(),
    companyName: z.string().trim().max(160).optional(),
    companyDescription: z.string().trim().max(800).optional(),
    companyStage: z.string().trim().max(100).optional(),
    roleTitle: z.string().trim().max(200).optional(),
    recipientName: z.string().trim().max(120).optional(),
    recipientDesignation: z.string().trim().max(160).optional(),
    recipientRelationship: z.string().trim().max(200).optional(),
    customInstruction: z.string().trim().max(500).optional(),
    existingSubject: z.string().trim().max(200).optional(),
    existingBody: z.string().trim().max(6000).optional(),
    previousContactDate: z.string().trim().max(64).optional(),
  })
  .superRefine((val, ctx) => {
    const action = val.action ?? "generate";
    const isRefinement = action !== "generate";

    if (isRefinement) {
      if (action === "improve_subject") {
        if (!val.existingBody?.trim() && !val.existingSubject?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["existingSubject"],
            message: "Provide a subject or draft body to improve the subject line.",
          });
        }
      } else if (!val.existingBody?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["existingBody"],
          message: "Provide an existing draft body before applying an edit action.",
        });
      }
      return;
    }

    if (val.channel === "linkedin") {
      if (!val.contactId && !val.companyName?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["contactId"],
          message: "Select a referral contact or provide a company name.",
        });
      }
      if (val.mode && !linkedinOutreachModeSchema.safeParse(val.mode).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mode"],
          message: "Select a valid LinkedIn outreach format.",
        });
      }
    } else {
      const hasGeneralTarget =
        val.purpose === "general" &&
        Boolean(val.recipientName?.trim() || val.customInstruction?.trim());
      if (!val.contactId && !val.jobId && !val.companyName?.trim() && !hasGeneralTarget) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["companyName"],
          message: "Select a job, referral contact, or enter a target company name.",
        });
      }
      if (val.mode && !emailOutreachModeSchema.safeParse(val.mode).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mode"],
          message: "Select a valid email outreach mode.",
        });
      }
    }
  });

export type GenerateOutreachRequest = z.input<typeof generateOutreachRequestSchema>;

export interface OutreachAlternativeDTO {
  id: string;
  style: OutreachAlternativeStyle;
  label: string;
  subject: string | null;
  body: string;
  wordCount: number;
}

export interface OutreachSelectedLinkDTO {
  label: string;
  url: string;
  category: string;
  reason: string;
}

export interface OutreachRelevanceItemDTO {
  requirement: string;
  evidence: string | null;
}

export interface OutreachAnalysisDTO {
  role: string | null;
  requiredSkills: string[];
  matchedSkills: string[];
  relevantProjects: string[];
  relevantAchievements: string[];
  gaps: string[];
}

export interface GenerateOutreachResponse {
  channel: OutreachChannel;
  purpose: OutreachPurpose;
  type: OutreachPurpose;
  mode: OutreachMode;
  tone: OutreachTone;
  action: OutreachAction;
  provider: EmailProvider;
  fallbackUsed: boolean;
  fallbackReason: EmailFallbackReason | null;
  requestId: string;
  subject: string | null;
  body: string;
  recipientEmail: string | null;
  ccEmails: string[];
  bccEmails: string[];
  alternatives: OutreachAlternativeDTO[];
  includedFacts: string[];
  omittedFacts: string[];
  warnings: string[];
  analysis: OutreachAnalysisDTO;
  contextSummary: {
    company: string;
    role: string | null;
    usedProjects: string[];
    usedSkills: string[];
    selectedLinks: OutreachSelectedLinkDTO[];
    relevanceMap: OutreachRelevanceItemDTO[];
    missingProfileHints: string[];
  };
}
