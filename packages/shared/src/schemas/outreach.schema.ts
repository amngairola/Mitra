import { z } from "zod";

export const outreachChannelSchema = z.enum(["email", "linkedin"]);
export type OutreachChannel = z.infer<typeof outreachChannelSchema>;

export const emailOutreachModeSchema = z.enum(["standard", "short", "project_focused"]);
export type EmailOutreachMode = z.infer<typeof emailOutreachModeSchema>;

export const linkedinOutreachModeSchema = z.enum(["connection", "direct_referral", "follow_up"]);
export type LinkedInOutreachMode = z.infer<typeof linkedinOutreachModeSchema>;

export const outreachModeSchema = z.union([emailOutreachModeSchema, linkedinOutreachModeSchema]);
export type OutreachMode = z.infer<typeof outreachModeSchema>;

export const outreachAlternativeStyleSchema = z.enum(["concise", "project_focused", "friendly"]);
export type OutreachAlternativeStyle = z.infer<typeof outreachAlternativeStyleSchema>;

export const generateOutreachRequestSchema = z
  .object({
    channel: outreachChannelSchema,
    mode: outreachModeSchema,
    contactId: z.string().trim().min(1, "Referral contact is required").max(128),
    jobId: z.string().trim().min(1).max(128).nullable().optional(),
    customInstruction: z.string().trim().max(500).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.channel === "email" && !emailOutreachModeSchema.safeParse(val.mode).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mode"],
        message: "Select a valid email outreach mode (standard, short, or project_focused).",
      });
    }
    if (val.channel === "linkedin" && !linkedinOutreachModeSchema.safeParse(val.mode).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mode"],
        message: "Select a valid LinkedIn outreach mode (connection, direct_referral, or follow_up).",
      });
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

export interface GenerateOutreachResponse {
  channel: OutreachChannel;
  mode: OutreachMode;
  alternatives: OutreachAlternativeDTO[];
  contextSummary: {
    company: string;
    role: string | null;
    usedProjects: string[];
    usedSkills: string[];
  };
}
