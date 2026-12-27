import type {
  OutreachAlternativeDTO,
  OutreachAlternativeStyle,
  OutreachChannel,
} from "@applyflow/shared";
import crypto from "node:crypto";
import { AppError } from "../../utils/appError.js";

export interface RawOutreachAlternative {
  style?: string;
  label?: string;
  subject?: string | null;
  body?: string;
}

const STYLE_LABELS: Record<OutreachAlternativeStyle, string> = {
  concise: "Concise & Direct",
  project_focused: "Project & Experience Focused",
  friendly: "Friendly & Conversational",
};

const VALID_STYLES: ReadonlySet<OutreachAlternativeStyle> = new Set([
  "concise",
  "project_focused",
  "friendly",
]);

const LEAKED_PROMPT_PATTERNS = [
  /STRICT FACTUALITY RULES/i,
  /Style references \(DO NOT copy/i,
  /Return strictly valid JSON/i,
  /OUTPUT CONSTRAINTS/i,
  /SYSTEM_PROMPT/i,
];

const UNSAFE_HTML_PATTERN = /<\s*(?:script|iframe|object|embed|style|img|svg|a)\b|javascript:/i;
const RAW_HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i;
const MARKDOWN_ARTIFACT_PATTERN = /```|^#{1,6}\s|\*\*[^*]+\*\*/m;

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1]?.trim() ?? trimmed;
}

function sanitizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function wordSimilarity(a: string, b: string): number {
  const toSet = (s: string) =>
    new Set(
      (s.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter(
        (w) => !["the", "and", "for", "with", "that", "this", "your", "you"].includes(w),
      ),
    );
  const setA = toSet(a);
  const setB = toSet(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap += 1;
  }
  return overlap / Math.max(setA.size, setB.size);
}

function isUnsafeOrLeaky(text: string): boolean {
  if (UNSAFE_HTML_PATTERN.test(text) || RAW_HTML_TAG_PATTERN.test(text)) return true;
  if (MARKDOWN_ARTIFACT_PATTERN.test(text)) return true;
  if (LEAKED_PROMPT_PATTERNS.some((re) => re.test(text))) return true;
  return false;
}

function normalizeStyle(rawStyle: string | undefined, fallbackIndex: number): OutreachAlternativeStyle {
  if (rawStyle && VALID_STYLES.has(rawStyle as OutreachAlternativeStyle)) {
    return rawStyle as OutreachAlternativeStyle;
  }
  const order: OutreachAlternativeStyle[] = ["concise", "project_focused", "friendly"];
  return order[fallbackIndex % order.length]!;
}

export function parseRawOutreachJson(rawOutput: string): RawOutreachAlternative[] {
  const cleaned = stripJsonFence(rawOutput);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AppError(
      502,
      "AI_OUTPUT_INVALID",
      "Unable to generate clean outreach suggestions right now. Please try again.",
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("alternatives" in parsed) ||
    !Array.isArray((parsed as { alternatives?: unknown }).alternatives)
  ) {
    throw new AppError(
      502,
      "AI_OUTPUT_INVALID",
      "Unable to generate clean outreach suggestions right now. Please try again.",
    );
  }

  return (parsed as { alternatives: RawOutreachAlternative[] }).alternatives;
}

export function validateOutreachAlternatives(
  rawAlternatives: RawOutreachAlternative[],
  channel: OutreachChannel,
): OutreachAlternativeDTO[] {
  const accepted: OutreachAlternativeDTO[] = [];

  for (let i = 0; i < rawAlternatives.length; i++) {
    const item = rawAlternatives[i];
    if (!item || typeof item.body !== "string") continue;

    const body = sanitizeText(item.body);
    if (!body) continue;
    if (isUnsafeOrLeaky(body)) continue;
    if (body.startsWith("{") && body.endsWith("}")) continue;

    const wordCount = countWords(body);
    if (channel === "email") {
      if (wordCount < 40 || wordCount > 240) continue;
      if (typeof item.subject !== "string") continue;
      const subject = sanitizeText(item.subject).replace(/\n+/g, " ");
      if (!subject || subject.length > 140 || isUnsafeOrLeaky(subject)) continue;

      if (accepted.some((prev) => wordSimilarity(prev.body, body) > 0.88)) continue;

      const style = normalizeStyle(item.style, i);
      accepted.push({
        id: `alt-${crypto.randomUUID().slice(0, 8)}`,
        style,
        label: item.label?.trim() || STYLE_LABELS[style],
        subject,
        body,
        wordCount,
      });
    } else {
      if (wordCount < 18 || wordCount > 120) continue;
      if (accepted.some((prev) => wordSimilarity(prev.body, body) > 0.88)) continue;

      const style = normalizeStyle(item.style, i);
      accepted.push({
        id: `alt-${crypto.randomUUID().slice(0, 8)}`,
        style,
        label: item.label?.trim() || STYLE_LABELS[style],
        subject: null,
        body,
        wordCount,
      });
    }

    if (accepted.length === 3) break;
  }

  if (accepted.length < 2) {
    throw new AppError(
      502,
      "AI_OUTPUT_INVALID",
      "Generated suggestions did not meet quality checks. Please try again.",
    );
  }

  return accepted;
}
