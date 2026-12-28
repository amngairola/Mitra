import type {
  OutreachAction,
  OutreachAlternativeDTO,
  OutreachAlternativeStyle,
  OutreachChannel,
} from "@applyflow/shared";
import crypto from "node:crypto";
import { AppError } from "../../utils/appError.js";
import { stripThinkingBlocks } from "../ai/huggingFaceEmailModel.js";

export interface RawOutreachAlternative {
  style?: string;
  label?: string;
  title?: string;
  subject?: string | null;
  body?: string;
}

export interface ParsedOutreachPayload {
  alternatives: RawOutreachAlternative[];
  includedFacts: string[];
  omittedFacts: string[];
  warnings: string[];
}

const STYLE_LABELS: Record<OutreachAlternativeStyle, string> = {
  concise: "Concise & Direct",
  technical: "Technical & Project-Focused",
  startup: "Startup-Focused",
  project_focused: "Project & Experience Focused",
  friendly: "Friendly & Conversational",
};

const VALID_STYLES: ReadonlySet<OutreachAlternativeStyle> = new Set([
  "concise",
  "technical",
  "startup",
  "project_focused",
  "friendly",
]);

const LEAKED_PROMPT_PATTERNS = [
  /STRICT FACTUALITY RULES/i,
  /STYLE REFERENCE EXAMPLES/i,
  /VERIFIED TARGET CONTEXT/i,
  /VERIFIED CANDIDATE CONTEXT/i,
  /Return strictly valid JSON/i,
  /SYSTEM_PROMPT/i,
];

const GENERIC_FILLER_PATTERNS = [
  /\bi am passionate about technology\b/i,
  /\bi am a hardworking individual\b/i,
  /\bi am eager to contribute to your organization\b/i,
  /\bplease find my (?:resume|background and relevant experience) attached for your consideration\b/i,
];

const SOFT_BOILERPLATE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "Contains generic opener ('I hope this email finds you well').", regex: /\bi hope this (?:email|message|note) finds you well\b/i },
  { label: "Contains cliché phrase ('thrilled to apply').", regex: /\bi am thrilled to apply\b/i },
  { label: "Contains cliché phrase ('keen interest').", regex: /\bkeen interest\b/i },
  { label: "Contains cliché phrase ('dream company').", regex: /\bdream company\b/i },
  { label: "Contains cliché phrase ('perfect fit').", regex: /\bperfect fit\b/i },
];

const UNSAFE_HTML_PATTERN = /<\s*(?:script|iframe|object|embed|style|img|svg|a)\b|javascript:/i;
const RAW_HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i;
const MARKDOWN_ARTIFACT_PATTERN = /```|^#{1,6}\s|\*\*[^*]+\*\*/m;
const URL_IN_TEXT_PATTERN = /https?:\/\/[^\s)>\]"']+/gi;
const YEARS_EXP_PATTERN = /\b(\d+)\+?\s+years?\s+of\s+(?:experience|building|developing|engineering)\b/gi;

/** Technologies checked strictly for unsupported first-person experience claims. */
const CLAIM_CHECKED_TECHS = [
  "kubernetes",
  "terraform",
  "rust",
  "golang",
  "kafka",
  "graphql",
  "django",
  "spring boot",
  "ruby on rails",
  "swift",
  "kotlin",
  "flutter",
];

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function stripJsonFence(raw: string): string {
  const withoutThink = stripThinkingBlocks(raw);
  const trimmed = withoutThink.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const unwrapped = fenced?.[1]?.trim() ?? trimmed;
  if (unwrapped.startsWith("{") && unwrapped.endsWith("}")) {
    return unwrapped;
  }
  const firstBrace = unwrapped.indexOf("{");
  const lastBrace = unwrapped.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return unwrapped.slice(firstBrace, lastBrace + 1);
  }
  return unwrapped;
}

function sanitizeText(value: string): string {
  return stripThinkingBlocks(value).replace(/\r\n/g, "\n").trim();
}

function normalizeUrlForCompare(raw: string): string {
  return raw.replace(/[.,;!?]+$/, "").replace(/\/+$/, "").toLowerCase();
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

function hasInventedUrl(text: string, allowedUrls: string[]): boolean {
  const matches = text.match(URL_IN_TEXT_PATTERN) ?? [];
  if (matches.length === 0) return false;
  if (allowedUrls.length === 0) return true;
  const allowedSet = new Set(allowedUrls.map(normalizeUrlForCompare));
  return matches.some((raw) => !allowedSet.has(normalizeUrlForCompare(raw)));
}

function hasUnsupportedSkillClaim(text: string, verifiedCorpusText: string): boolean {
  const lower = text.toLowerCase();
  for (const tech of CLAIM_CHECKED_TECHS) {
    if (verifiedCorpusText.includes(tech)) continue;
    const escaped = tech.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const claimRe = new RegExp(
      `\\b(?:experience (?:with|in|using|building)|proficient in|skilled in|years (?:of experience )?(?:with|in)|built [^.\\n]{0,40} with)\\s+[^.\\n]{0,40}\\b${escaped}\\b`,
      "i",
    );
    if (claimRe.test(lower)) return true;
  }
  return false;
}

function hasUnverifiedYearsClaim(text: string, verifiedCorpusText: string): boolean {
  YEARS_EXP_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = YEARS_EXP_PATTERN.exec(text)) !== null) {
    const years = match[1];
    if (!years) continue;
    const inCorpus = new RegExp(`\\b${years}\\+?\\s+years?\\b`, "i").test(verifiedCorpusText);
    if (!inCorpus) return true;
  }
  return false;
}

function isUnsafeOrLowQuality(
  text: string,
  options?: { allowedUrls?: string[]; verifiedCorpusText?: string },
): boolean {
  if (UNSAFE_HTML_PATTERN.test(text) || RAW_HTML_TAG_PATTERN.test(text)) return true;
  if (MARKDOWN_ARTIFACT_PATTERN.test(text)) return true;
  if (LEAKED_PROMPT_PATTERNS.some((re) => re.test(text))) return true;
  if (GENERIC_FILLER_PATTERNS.some((re) => re.test(text))) return true;
  if (options?.allowedUrls && hasInventedUrl(text, options.allowedUrls)) return true;
  if (options?.verifiedCorpusText && hasUnsupportedSkillClaim(text, options.verifiedCorpusText)) {
    return true;
  }
  return false;
}

function normalizeStyle(
  rawStyle: string | undefined,
  channel: OutreachChannel,
  fallbackIndex: number,
): OutreachAlternativeStyle {
  if (rawStyle && VALID_STYLES.has(rawStyle as OutreachAlternativeStyle)) {
    return rawStyle as OutreachAlternativeStyle;
  }
  const order: OutreachAlternativeStyle[] =
    channel === "email"
      ? ["concise", "technical", "startup"]
      : ["concise", "project_focused", "friendly"];
  return order[fallbackIndex % order.length]!;
}

function sanitizeStringList(value: unknown, maxItems = 8): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => sanitizeText(entry).slice(0, 140))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function parseRawOutreachPayload(rawOutput: string): ParsedOutreachPayload {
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

  if (typeof parsed !== "object" || parsed === null) {
    throw new AppError(
      502,
      "AI_OUTPUT_INVALID",
      "Unable to generate clean outreach suggestions right now. Please try again.",
    );
  }

  const record = parsed as Record<string, unknown>;

  if (Array.isArray(record.alternatives)) {
    return {
      alternatives: record.alternatives as RawOutreachAlternative[],
      includedFacts: sanitizeStringList(record.includedFacts),
      omittedFacts: sanitizeStringList(record.omittedFacts),
      warnings: sanitizeStringList(record.warnings),
    };
  }

  // Also normalize single-object structured email response cleanly if model returns top-level subject/body
  if (typeof record.body === "string" && record.body.trim()) {
    return {
      alternatives: [
        {
          style: "concise",
          label: "Concise & Direct",
          subject: typeof record.subject === "string" ? record.subject : null,
          body: record.body,
        },
      ],
      includedFacts: sanitizeStringList(record.includedFacts),
      omittedFacts: sanitizeStringList(record.omittedFacts),
      warnings: sanitizeStringList(record.warnings),
    };
  }

  throw new AppError(
    502,
    "AI_OUTPUT_INVALID",
    "Unable to generate clean outreach suggestions right now. Please try again.",
  );
}

export function parseRawOutreachJson(rawOutput: string): RawOutreachAlternative[] {
  return parseRawOutreachPayload(rawOutput).alternatives;
}

export function validateOutreachAlternatives(
  rawAlternatives: RawOutreachAlternative[],
  channel: OutreachChannel,
  options?: {
    allowedUrls?: string[];
    verifiedCorpusText?: string;
    action?: OutreachAction;
    existingBody?: string;
    candidateName?: string;
    companyName?: string;
  },
): OutreachAlternativeDTO[] {
  const accepted: OutreachAlternativeDTO[] = [];
  const action = options?.action ?? "generate";
  const isImproveSubject = action === "improve_subject";
  const isShorten = action === "shorten";

  for (let i = 0; i < rawAlternatives.length; i++) {
    const item = rawAlternatives[i];
    if (!item) continue;

    const rawBody =
      isImproveSubject && options?.existingBody ? options.existingBody : item.body;
    if (typeof rawBody !== "string") continue;

    const body = sanitizeText(rawBody);
    if (!body) continue;
    if (!isImproveSubject && isUnsafeOrLowQuality(body, options)) continue;
    if (body.startsWith("{") && body.endsWith("}")) continue;

    const wordCount = countWords(body);
    if (channel === "email") {
      const minWords = isShorten ? 20 : isImproveSubject ? 1 : 40;
      const maxWords = isImproveSubject ? 1000 : 250;
      if (wordCount < minWords || wordCount > maxWords) continue;
      if (typeof item.subject !== "string") continue;
      const subject = sanitizeText(item.subject).replace(/\n+/g, " ");
      if (!subject || subject.length > 140 || isUnsafeOrLowQuality(subject, options)) continue;
      if (
        !isImproveSubject &&
        accepted.some((prev) => wordSimilarity(prev.body, body) > 0.88)
      ) {
        continue;
      }
      if (
        isImproveSubject &&
        accepted.some((prev) => prev.subject?.toLowerCase() === subject.toLowerCase())
      ) {
        continue;
      }

      const style = normalizeStyle(item.style, channel, i);
      accepted.push({
        id: `alt-${crypto.randomUUID().slice(0, 8)}`,
        style,
        label: item.label?.trim() || item.title?.trim() || STYLE_LABELS[style],
        subject,
        body,
        wordCount,
      });
    } else {
      if (wordCount < 18 || wordCount > 120) continue;
      if (accepted.some((prev) => wordSimilarity(prev.body, body) > 0.88)) continue;

      const style = normalizeStyle(item.style, channel, i);
      accepted.push({
        id: `alt-${crypto.randomUUID().slice(0, 8)}`,
        style,
        label: item.label?.trim() || item.title?.trim() || STYLE_LABELS[style],
        subject: null,
        body,
        wordCount,
      });
    }

    if (accepted.length === 3) break;
  }

  const minAccepted = action === "generate" ? 2 : 1;
  if (accepted.length < minAccepted) {
    throw new AppError(
      502,
      "AI_OUTPUT_INVALID",
      "Generated suggestions did not meet quality checks. Please try again.",
    );
  }

  return accepted;
}

export function collectFactualityWarnings(params: {
  alternatives: OutreachAlternativeDTO[];
  verifiedCorpusText: string;
  candidateName?: string;
  companyName?: string;
}): string[] {
  const warnings: string[] = [];
  const primary = params.alternatives[0];
  if (!primary) return warnings;

  const combined = `${primary.subject ?? ""}\n${primary.body}`;

  for (const check of SOFT_BOILERPLATE_PATTERNS) {
    if (check.regex.test(combined)) {
      warnings.push(check.label);
    }
  }

  if (
    params.verifiedCorpusText &&
    hasUnverifiedYearsClaim(combined, params.verifiedCorpusText)
  ) {
    warnings.push(
      "Review years-of-experience phrasing carefully to confirm it matches your actual background.",
    );
  }

  if (
    params.candidateName &&
    params.candidateName.trim() &&
    !combined.toLowerCase().includes(params.candidateName.split(" ")[0]!.toLowerCase())
  ) {
    warnings.push("Consider adding your name to the email sign-off.");
  }

  return warnings.slice(0, 5);
}
