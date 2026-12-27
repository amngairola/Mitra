import { z } from "zod";

export interface GmailConnectionStatusDTO {
  configured: boolean;
  missingEnvVars: string[];
  redirectUri?: string | null;
  redirectUriValid?: boolean;
  configErrors?: string[];
  connected: boolean;
  gmailEmail: string | null;
  scope: string | null;
  connectedAt: string | null;
}

export interface GmailConnectUrlResponse {
  authorizationUrl: string;
}

export const createGmailDraftSchema = z.object({
  to: z.string().trim().email("Enter a valid recipient email address").max(255),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Email body is required").max(50000),
  htmlBody: z.string().max(100000).optional(),
});
export type CreateGmailDraftRequest = z.infer<typeof createGmailDraftSchema>;

export const sendGmailEmailSchema = z.object({
  to: z.string().trim().email("Enter a valid recipient email address").max(255),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Email body is required").max(50000),
  htmlBody: z.string().max(100000).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key is required")
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/, "Invalid idempotency key format"),
});
export type SendGmailEmailRequest = z.infer<typeof sendGmailEmailSchema>;

export interface GmailDraftResponse {
  draftId: string;
  gmailEmail: string;
  createdAt: string;
}

export interface GmailSendResponse {
  messageId: string;
  threadId: string | null;
  gmailEmail: string;
  sentAt: string;
  deduplicated?: boolean;
}

export interface GmailMessageLogDTO {
  id: string;
  action: "DRAFT" | "SENT";
  gmailDraftId: string | null;
  gmailMessageId: string | null;
  recipientEmail: string;
  subject: string;
  createdAt: string;
}
