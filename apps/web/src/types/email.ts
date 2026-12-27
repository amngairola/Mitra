export type EmailTone = "professional" | "concise" | "friendly";

export type EmailRecordStatus = "draft_preview" | "sent_preview" | "generated";

export interface EmailRecord {
  id: string;
  recipientEmail: string;
  recipientName?: string;
  company?: string;
  jobTitle?: string;
  subject: string;
  body: string;
  tone: EmailTone;
  status: EmailRecordStatus;
  kind: "application" | "referral" | "follow_up";
  createdAt: string;
  updatedAt: string;
}

export interface SaveEmailDraftInput {
  recipientEmail: string;
  recipientName?: string;
  company?: string;
  jobTitle?: string;
  subject: string;
  body: string;
  tone: EmailTone;
  kind: EmailRecord["kind"];
}

export const EMAIL_TONE_OPTIONS: ReadonlyArray<{
  value: EmailTone;
  label: string;
  description: string;
}> = [
  {
    value: "professional",
    label: "Professional",
    description: "Structured, formal, and polished tone",
  },
  {
    value: "concise",
    label: "Concise",
    description: "Short, direct, and easy to skim",
  },
  {
    value: "friendly",
    label: "Friendly",
    description: "Warm, approachable, and conversational",
  },
];
