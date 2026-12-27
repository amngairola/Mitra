import { z } from "zod";

export const emailComposerSchema = z.object({
  recipientEmail: z.string().trim().min(1, "Recipient email is required").email("Enter a valid email"),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters"),
  body: z.string().trim().min(20, "Email body must be at least 20 characters"),
  tone: z.enum(["professional", "concise", "friendly"]),
});

export type EmailComposerFormValues = z.infer<typeof emailComposerSchema>;
