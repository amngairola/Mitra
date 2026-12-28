import { z } from "zod";

const singleEmail = z.string().trim().email("Enter a valid email");

export const emailComposerSchema = z.object({
  recipientEmail: z
    .string()
    .trim()
    .min(1, "Recipient email is required")
    .refine(
      (value) => {
        const parts = value.split(",").map((p) => p.trim());
        return parts.length > 0 && parts.length <= 10 && parts.every((p) => singleEmail.safeParse(p).success);
      },
      "Enter a valid email (or multiple separated by commas)",
    ),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters"),
  body: z.string().trim().min(20, "Email body must be at least 20 characters"),
  tone: z.enum(["professional", "concise", "friendly"]),
});

export type EmailComposerFormValues = z.infer<typeof emailComposerSchema>;
