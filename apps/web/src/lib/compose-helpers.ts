import { getSafeExternalUrl } from "@/lib/utils";

export type RecipientField = "to" | "cc" | "bcc";

export const GMAIL_COMPOSE_URL_MAX_LENGTH = 1950;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmailList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || !EMAIL_PATTERN.test(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
  }
  return out;
}

export function formatEmailList(emails: string[]): string {
  return emails.join(", ");
}

export function getEmailAssignmentField(
  email: string | null | undefined,
  lists: { to: string; cc: string; bcc: string },
): RecipientField | null {
  if (!email?.trim()) return null;
  const target = email.trim().toLowerCase();
  if (parseEmailList(lists.to).some((e) => e.toLowerCase() === target)) return "to";
  if (parseEmailList(lists.cc).some((e) => e.toLowerCase() === target)) return "cc";
  if (parseEmailList(lists.bcc).some((e) => e.toLowerCase() === target)) return "bcc";
  return null;
}

export function assignEmailToField(params: {
  email: string;
  targetField: RecipientField | "remove";
  to: string;
  cc: string;
  bcc: string;
}): { to: string; cc: string; bcc: string } {
  const cleanEmail = params.email.trim();
  const targetLower = cleanEmail.toLowerCase();

  const filterOut = (raw: string) =>
    parseEmailList(raw).filter((e) => e.toLowerCase() !== targetLower);

  const nextTo = filterOut(params.to);
  const nextCc = filterOut(params.cc);
  const nextBcc = filterOut(params.bcc);

  if (params.targetField === "to" && EMAIL_PATTERN.test(cleanEmail)) {
    nextTo.push(cleanEmail);
  } else if (params.targetField === "cc" && EMAIL_PATTERN.test(cleanEmail)) {
    nextCc.push(cleanEmail);
  } else if (params.targetField === "bcc" && EMAIL_PATTERN.test(cleanEmail)) {
    nextBcc.push(cleanEmail);
  }

  return {
    to: formatEmailList(nextTo),
    cc: formatEmailList(nextCc),
    bcc: formatEmailList(nextBcc),
  };
}

export function formatCompleteEmailForCopy(input: {
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
}): string {
  const lines: string[] = [];
  const toList = input.to ? parseEmailList(input.to) : [];
  const ccList = input.cc ? parseEmailList(input.cc) : [];
  const bccList = input.bcc ? parseEmailList(input.bcc) : [];
  const subject = input.subject?.trim() ?? "";
  const body = input.body?.trim() ?? "";

  if (toList.length > 0) {
    lines.push(`To: ${toList.join(", ")}`);
  } else if (input.to?.trim()) {
    lines.push(`To: ${input.to.trim()}`);
  }
  if (ccList.length > 0) {
    lines.push(`CC: ${ccList.join(", ")}`);
  }
  if (bccList.length > 0) {
    lines.push(`BCC: ${bccList.join(", ")}`);
  }
  if (subject) {
    lines.push(`Subject: ${subject}`);
  }
  if (body) {
    if (lines.length > 0) lines.push("");
    lines.push(body);
  }
  return lines.join("\n");
}

export interface GmailComposeUrlResult {
  url: string;
  tooLong: boolean;
  length: number;
}

export function buildGmailComposeUrl(input: {
  to?: string;
  cc?: string | string[];
  bcc?: string | string[];
  subject?: string;
  body?: string;
  maxLength?: number;
}): GmailComposeUrlResult {
  const params = new URLSearchParams();
  params.set("view", "cm");
  params.set("fs", "1");

  const normalizeRecipients = (value?: string | string[]) => {
    if (!value) return "";
    if (Array.isArray(value)) {
      return value.map((v) => v.trim()).filter(Boolean).join(",");
    }
    const parsed = parseEmailList(value);
    if (parsed.length > 0) return parsed.join(",");
    return value.trim();
  };

  const toValue = normalizeRecipients(input.to);
  const ccValue = normalizeRecipients(input.cc);
  const bccValue = normalizeRecipients(input.bcc);
  const subjectValue = input.subject?.trim() ?? "";
  const bodyValue = input.body?.trim() ?? "";

  if (toValue) params.set("to", toValue);
  if (ccValue) params.set("cc", ccValue);
  if (bccValue) params.set("bcc", bccValue);
  if (subjectValue) params.set("su", subjectValue);
  if (bodyValue) params.set("body", bodyValue);

  const query = params.toString().replace(/\+/g, "%20");
  const url = `https://mail.google.com/mail/?${query}`;
  const limit = input.maxLength ?? GMAIL_COMPOSE_URL_MAX_LENGTH;

  return {
    url,
    tooLong: url.length > limit,
    length: url.length,
  };
}

export function getSafeLinkedInProfileUrl(raw?: string | null): string | null {
  const safe = getSafeExternalUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getUserSavedLinkedInUrl(
  links: ReadonlyArray<{ category: string; url: string; isActive?: boolean }>,
): string | null {
  for (const link of links) {
    if (link.isActive === false) continue;
    if (link.category === "LINKEDIN") {
      const safe = getSafeLinkedInProfileUrl(link.url);
      if (safe) return safe;
    }
  }
  for (const link of links) {
    if (link.isActive === false) continue;
    const safe = getSafeLinkedInProfileUrl(link.url);
    if (safe) return safe;
  }
  return null;
}

export function buildLinkedInReferralNote(input: {
  contactName: string;
  company: string;
  role?: string | null;
  candidateName?: string | null;
}): string {
  const firstName = input.contactName.trim().split(/\s+/)[0] || "there";
  const rolePhrase = input.role?.trim()
    ? ` for the ${input.role.trim()} role`
    : "";
  const signOff = input.candidateName?.trim()
    ? `\n\nBest,\n${input.candidateName.trim()}`
    : "";

  return (
    `Hi ${firstName}, hope you're doing well! I saw an opening at ${input.company.trim()}${rolePhrase} and wanted to reach out since I'm very interested in the team. If you're open to sharing any advice or referring me, I'd really appreciate it.` +
    signOff
  );
}
