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
]);
export type OutreachPurpose = z.infer<typeof outreachPurposeSchema>;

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
  })
  .superRefine((val, ctx) => {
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
      if (!val.contactId && !val.jobId && !val.companyName?.trim()) {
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

export type GenerateOutreachRequest = z.infer<typeof generateOutreachRequestSchema>;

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

export interface GenerateOutreachResponse {
  channel: OutreachChannel;
  purpose: OutreachPurpose;
  mode: OutreachMode;
  alternatives: OutreachAlternativeDTO[];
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
