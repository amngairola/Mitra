import type { OutreachAction, OutreachTone } from "@applyflow/shared";
import type { EmailTone } from "@/types";

export const OUTREACH_TONE_OPTIONS: ReadonlyArray<{
  value: OutreachTone;
  label: string;
  description: string;
}> = [
  {
    value: "professional_direct",
    label: "Professional & Direct",
    description: "Crisp, clear, and zero fluff",
  },
  {
    value: "friendly_conversational",
    label: "Friendly & Conversational",
    description: "Warm and approachable human phrasing",
  },
  {
    value: "technical_detailed",
    label: "Technical & Detailed",
    description: "Highlights architecture and trade-offs",
  },
  {
    value: "startup_focused",
    label: "Startup-Focused",
    description: "Ownership, speed, and shipping mindset",
  },
  {
    value: "concise_confident",
    label: "Concise & Confident",
    description: "Tight sentences and high signal",
  },
];

export const REFINEMENT_ACTIONS: ReadonlyArray<{
  action: Exclude<OutreachAction, "generate">;
  label: string;
  emailOnly?: boolean;
}> = [
  { action: "rewrite", label: "Rewrite" },
  { action: "shorten", label: "Shorten" },
  { action: "expand", label: "Expand" },
  { action: "make_technical", label: "Make more technical" },
  { action: "make_conversational", label: "Make more conversational" },
  { action: "improve_subject", label: "Improve subject line", emailOnly: true },
];

export function mapOutreachToneToTemplateTone(tone: OutreachTone): EmailTone {
  switch (tone) {
    case "friendly_conversational":
      return "friendly";
    case "concise_confident":
    case "startup_focused":
      return "concise";
    case "technical_detailed":
    case "professional_direct":
    default:
      return "professional";
  }
}
