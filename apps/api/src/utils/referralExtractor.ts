import type { ExtractedReferralData, ReferralSourceType } from "@applyflow/shared";

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const LINKEDIN_REGEX = /https?:\/\/(?:[a-z0-9-]+\.)?linkedin\.com\/[^\s,;|)]+/i;

export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed || null;
}

export function normalizeLinkedInUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?/, "")
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "");
  }
}

export function normalizeTextKey(value: string | null | undefined): string {
  if (!value) return "";
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function matchLabeledLine(lines: string[], regex: RegExp): string {
  for (const line of lines) {
    const match = regex.exec(line);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return "";
}

/**
 * Deterministic extractor for pasted or OCR'd referral contact details.
 * Never scrapes LinkedIn or invents missing fields.
 */
export function extractReferralFromText(
  rawText: string,
  sourceType: ReferralSourceType,
): ExtractedReferralData {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const email = EMAIL_REGEX.exec(cleaned)?.[0]?.toLowerCase() ?? "";
  const linkedinUrl = LINKEDIN_REGEX.exec(cleaned)?.[0]?.replace(/[.,;)]+$/, "") ?? "";

  let name = matchLabeledLine(lines, /^(?:name|contact)\s*[:\-]\s*(.+)$/i);
  let company = matchLabeledLine(lines, /^(?:company|organization|employer)\s*[:\-]\s*(.+)$/i);
  let designation = matchLabeledLine(
    lines,
    /^(?:designation|title|role|position)\s*[:\-]\s*(.+)$/i,
  );
  let notes = matchLabeledLine(lines, /^(?:notes?|context)\s*[:\-]\s*(.+)$/i);

  // Heuristic fallback for "Designation at Company" / "Name — Designation @ Company" lines
  for (const line of lines) {
    if (EMAIL_REGEX.test(line) && !line.includes(" ")) continue;
    if (LINKEDIN_REGEX.test(line) && line.startsWith("http")) continue;

    const atMatch = /^(.{2,80}?)\s+(?:at|@)\s+(.{2,80})$/i.exec(line);
    if (atMatch) {
      if (!designation) designation = atMatch[1]!.trim();
      if (!company) company = atMatch[2]!.trim();
      continue;
    }

    if (!name && !/^(name|email|linkedin|company|role|title|designation|notes?)\s*[:\-]/i.test(line)) {
      if (/^[A-Za-z][A-Za-z .'-]{1,60}$/.test(line)) {
        name = line;
      }
    }
  }

  if (!notes && lines.length > 0) {
    notes = cleaned.slice(0, 400);
  }

  return {
    name: name.slice(0, 160),
    company: company.slice(0, 160),
    designation: designation.slice(0, 160),
    email: email.slice(0, 255),
    linkedinUrl,
    notes: notes.slice(0, 2000),
    rawText: cleaned,
    sourceType,
  };
}
