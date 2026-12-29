import { z } from "zod";

export const composioToolkitSlugSchema = z
  .string()
  .trim()
  .min(1, "Toolkit slug is required")
  .max(80)
  .regex(/^[a-z0-9_-]+$/i, "Invalid toolkit slug");

export const composioConnectSchema = z.object({
  toolkit: composioToolkitSlugSchema,
  callbackUrl: z
    .string()
    .trim()
    .url("Callback URL must be valid")
    .refine((u) => /^https?:\/\//i.test(u), "Callback URL must use http:// or https://")
    .optional(),
});
export type ComposioConnectRequest = z.infer<typeof composioConnectSchema>;

export const composioSearchToolsSchema = z.object({
  query: z.string().trim().min(1, "Search query is required").max(300),
  toolkits: z.array(composioToolkitSlugSchema).max(10).optional(),
});
export type ComposioSearchToolsRequest = z.infer<typeof composioSearchToolsSchema>;

export const composioExecuteToolSchema = z.object({
  toolSlug: z
    .string()
    .trim()
    .min(1, "Tool slug is required")
    .max(120)
    .regex(/^[A-Z0-9_-]+$/i, "Invalid tool slug format"),
  arguments: z.record(z.string(), z.unknown()).optional().default({}),
  account: z.string().trim().min(1).max(128).optional(),
});
export type ComposioExecuteToolRequest = z.infer<typeof composioExecuteToolSchema>;

export interface ComposioToolkitDTO {
  slug: string;
  name: string;
  logo?: string | null;
  isNoAuth: boolean;
  connected: boolean;
  connectedAccountId: string | null;
  connectionStatus: string | null;
}

export interface ComposioStatusResponse {
  configured: boolean;
  sessionId: string | null;
  toolkits: ComposioToolkitDTO[];
}

export interface ComposioConnectResponse {
  sessionId: string;
  toolkit: string;
  connectionRequestId: string | null;
  status: string;
  redirectUrl: string | null;
}

export interface ComposioDiscoveredToolDTO {
  toolSlug: string;
  toolkit: string;
  description: string | null;
  inputSchema: Record<string, unknown> | null;
}

export interface ComposioSearchToolsResponse {
  sessionId: string;
  tools: ComposioDiscoveredToolDTO[];
  guidance: string[];
}

export interface ComposioExecuteToolResponse {
  sessionId: string;
  toolSlug: string;
  resultType: "completed" | "failed" | "blocked";
  logId: string;
  data: Record<string, unknown>;
  error: string | null;
}

const singleComposioEmailSchema = z.string().trim().email("Enter a valid email address").max(255);

const composioRecipientListStringSchema = z
  .string()
  .trim()
  .min(1, "Recipient email is required")
  .max(2000)
  .refine(
    (value) => {
      const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
      if (parts.length === 0 || parts.length > 10) return false;
      return parts.every((part) => singleComposioEmailSchema.safeParse(part).success);
    },
    "Enter one or more valid email addresses separated by commas",
  );

const composioOptionalEmailArraySchema = z.array(singleComposioEmailSchema).max(20).optional();

const composioIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key must be at least 8 characters")
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid idempotency key format");

export const composioGmailConnectSchema = z.object({
  callbackUrl: z
    .string()
    .trim()
    .url("Callback URL must be valid")
    .refine((u) => /^https?:\/\//i.test(u), "Callback URL must use http:// or https://")
    .optional(),
});
export type ComposioGmailConnectRequest = z.infer<typeof composioGmailConnectSchema>;

export const composioGmailVerifySchema = z.object({
  connectedAccountId: z
    .string()
    .trim()
    .min(3)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/, "Invalid connected account ID")
    .optional(),
  status: z.string().trim().max(40).optional(),
});
export type ComposioGmailVerifyRequest = z.infer<typeof composioGmailVerifySchema>;

export const composioGmailDraftSchema = z.object({
  to: composioRecipientListStringSchema,
  extraRecipients: composioOptionalEmailArraySchema,
  cc: composioOptionalEmailArraySchema,
  bcc: composioOptionalEmailArraySchema,
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Email body is required").max(50000),
  htmlBody: z.string().max(100000).optional(),
  isHtml: z.boolean().optional(),
  threadId: z.string().trim().min(1).max(128).optional(),
  jobId: z.string().trim().min(1).max(128).optional(),
  idempotencyKey: composioIdempotencyKeySchema.optional(),
});
export type ComposioGmailDraftRequest = z.infer<typeof composioGmailDraftSchema>;

export const composioGmailSendSchema = z.object({
  to: composioRecipientListStringSchema,
  extraRecipients: composioOptionalEmailArraySchema,
  cc: composioOptionalEmailArraySchema,
  bcc: composioOptionalEmailArraySchema,
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Email body is required").max(50000),
  htmlBody: z.string().max(100000).optional(),
  isHtml: z.boolean().optional(),
  jobId: z.string().trim().min(1).max(128).optional(),
  idempotencyKey: composioIdempotencyKeySchema,
  approved: z.literal(true, {
    message: "Explicit user approval is required before sending an email.",
  }),
});
export type ComposioGmailSendRequest = z.infer<typeof composioGmailSendSchema>;

export const composioGmailSendDraftSchema = z.object({
  jobId: z.string().trim().min(1).max(128).optional(),
  idempotencyKey: composioIdempotencyKeySchema,
  approved: z.literal(true, {
    message: "Explicit user approval is required before sending a draft.",
  }),
});
export type ComposioGmailSendDraftRequest = z.infer<typeof composioGmailSendDraftSchema>;

export type ComposioGmailConnectionState =
  | "NOT_CONNECTED"
  | "INITIATED"
  | "INITIALIZING"
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "INACTIVE"
  | "FAILED"
  | "DISCONNECTED";

export interface ComposioGmailStatusResponse {
  configured: boolean;
  authConfigValid: boolean;
  configError: string | null;
  connected: boolean;
  needsReconnect: boolean;
  reconnectReason: string | null;
  status: ComposioGmailConnectionState;
  connectedAccountId: string | null;
  sessionId: string | null;
  connectedEmail: string | null;
  verifiedAt: string | null;
}

export interface ComposioGmailConnectResponse {
  sessionId: string;
  connectionRequestId: string | null;
  status: string;
  authorizationUrl: string | null;
  redirectUrl: string | null;
}

export interface ComposioGmailDraftResponse {
  sessionId: string;
  logId: string;
  draftId: string;
  messageId: string | null;
  threadId: string | null;
  displayUrl: string | null;
  connectedEmail: string | null;
  createdAt: string;
  deduplicated?: boolean;
}

export interface ComposioGmailDraftDetailResponse {
  sessionId: string;
  logId: string;
  draftId: string;
  messageId: string | null;
  threadId: string | null;
  to: string | null;
  sender: string | null;
  subject: string | null;
  snippet: string | null;
  messageText: string | null;
  displayUrl: string | null;
}

export interface ComposioGmailSendResponse {
  sessionId: string;
  logId: string;
  draftId?: string | null;
  messageId: string;
  threadId: string | null;
  displayUrl: string | null;
  connectedEmail: string | null;
  sentAt: string;
  deduplicated?: boolean;
}
