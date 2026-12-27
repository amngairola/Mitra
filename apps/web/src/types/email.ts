export type EmailTone = "professional" | "concise" | "friendly";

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
