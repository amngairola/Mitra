import type { ExtractedJobData, JobSourceType } from "@applyflow/shared";
import * as cheerio from "cheerio";

const EMPLOYMENT_TYPE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Full-time", regex: /\b(full[\s-]?time|permanent)\b/i },
  { label: "Part-time", regex: /\b(part[\s-]?time)\b/i },
  { label: "Internship", regex: /\b(intern|internship|co[\s-]?op)\b/i },
  { label: "Contract", regex: /\b(contract|freelance|contractor|temp(?:orary)?)\b/i },
];

const EXPERIENCE_LEVEL_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Intern", regex: /\b(internship|intern level|student)\b/i },
  { label: "Entry Level", regex: /\b(entry[\s-]?level|junior|new grad|graduate|fresher|0[\s-–]+2\s*years?)\b/i },
  { label: "Mid Level", regex: /\b(mid[\s-]?level|intermediate|2[\s-–]+5\s*years?|3\+?\s*years?)\b/i },
  { label: "Senior", regex: /\b(senior|sr\.?|5\+?\s*years?|6\+?\s*years?)\b/i },
  { label: "Staff / Lead", regex: /\b(staff|principal|lead|manager|director|head of)\b/i },
];

const SALARY_REGEX =
  /(?:[$€£₹]\s?\d[\d,]*(?:\.\d+)?\s?(?:k|K|L|LPA|lakhs?|M|m)?(?:\s*[-–—to]+\s*[$€£₹]?\s?\d[\d,]*(?:\.\d+)?\s?(?:k|K|L|LPA|lakhs?|M|m)?)?(?:\s*(?:\/|per)\s*(?:year|yr|annum|month|mo|hour|hr))?|\b\d{2,3}\s?k\s*[-–—to]+\s*\d{2,3}\s?k\b)/i;

function matchField(lines: string[], labels: RegExp): string {
  for (const line of lines) {
    const match = labels.exec(line);
    if (match?.[1]) {
      return match[1].trim().replace(/^[|\-:•·\s]+|[|\-:•·\s]+$/g, "");
    }
  }
  return "";
}

function detectEmploymentType(text: string): string {
  for (const item of EMPLOYMENT_TYPE_PATTERNS) {
    if (item.regex.test(text)) return item.label;
  }
  return "";
}

function detectExperienceLevel(text: string): string {
  for (const item of EXPERIENCE_LEVEL_PATTERNS) {
    if (item.regex.test(text)) return item.label;
  }
  return "";
}

function detectSalaryRange(text: string): string {
  const match = SALARY_REGEX.exec(text);
  return match?.[0]?.trim() ?? "";
}

function detectCompanyAndRoleFromHeader(lines: string[]): { company: string; role: string } {
  let role = matchField(lines, /^(?:job\s*title|role|position|title)\s*[:\-]\s*(.+)$/i);
  let company = matchField(lines, /^(?:company|organization|employer)\s*[:\-]\s*(.+)$/i);

  if (!role || !company) {
    for (const line of lines.slice(0, 6)) {
      const atMatch = /^(.{3,80}?)\s+(?:at|@)\s+(.{2,60})$/i.exec(line);
      if (atMatch) {
        if (!role) role = atMatch[1]!.trim();
        if (!company) company = atMatch[2]!.trim();
        break;
      }

      const sepMatch = /^(.{3,80}?)\s+[|\-–—]\s+(.{2,60})$/.exec(line);
      if (sepMatch && !/remote|hybrid|onsite|full|part|salary/i.test(sepMatch[2]!)) {
        if (!role) role = sepMatch[1]!.trim();
        if (!company) company = sepMatch[2]!.trim();
        break;
      }
    }
  }

  return { company, role };
}

/**
 * Deterministic extractor for pasted job description or OCR screenshot text.
 * Leaves unknown fields blank rather than fabricating values.
 */
export function extractJobFromText(
  rawText: string,
  sourceType: JobSourceType,
  jobUrl = "",
): ExtractedJobData {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const { company, role } = detectCompanyAndRoleFromHeader(lines);
  let location = matchField(lines, /^(?:location|office|city|where)\s*[:\-]\s*(.+)$/i);

  if (!location) {
    const modeMatch = /\b(remote(?:\s*\([^)]+\))?|hybrid|on[\s-]?site)\b/i.exec(cleaned);
    if (modeMatch?.[0]) {
      location = modeMatch[0].trim();
    }
  }

  return {
    company: company.slice(0, 160),
    role: role.slice(0, 200),
    description: cleaned.slice(0, 20_000),
    location: location.slice(0, 200),
    employmentType: detectEmploymentType(cleaned),
    experienceLevel: detectExperienceLevel(cleaned),
    salaryRange: detectSalaryRange(cleaned).slice(0, 120),
    jobUrl,
    rawText: cleaned,
    sourceType,
  };
}

function parseJsonLdJobPosting($: cheerio.CheerioAPI): Partial<ExtractedJobData> {
  const scripts = $('script[type="application/ld+json"]');
  for (let i = 0; i < scripts.length; i++) {
    const raw = $(scripts[i]).html();
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw) as unknown;
      const candidates = Array.isArray(parsed)
        ? parsed
        : typeof parsed === "object" && parsed !== null && "@graph" in parsed && Array.isArray((parsed as { "@graph": unknown[] })["@graph"])
          ? (parsed as { "@graph": unknown[] })["@graph"]
          : [parsed];

      for (const item of candidates) {
        if (typeof item !== "object" || item === null) continue;
        const record = item as Record<string, unknown>;
        if (record["@type"] !== "JobPosting") continue;

        const org = record.hiringOrganization as Record<string, unknown> | undefined;
        const loc = Array.isArray(record.jobLocation)
          ? (record.jobLocation[0] as Record<string, unknown> | undefined)
          : (record.jobLocation as Record<string, unknown> | undefined);
        const addr = loc?.address as Record<string, unknown> | undefined;
        const locationParts = [
          typeof addr?.addressLocality === "string" ? addr.addressLocality : "",
          typeof addr?.addressRegion === "string" ? addr.addressRegion : "",
          typeof addr?.addressCountry === "string" ? addr.addressCountry : "",
        ].filter(Boolean);

        const rawDesc = typeof record.description === "string" ? record.description : "";
        const cleanDesc = rawDesc ? cheerio.load(rawDesc).text().replace(/\s+/g, " ").trim() : "";

        const employment = Array.isArray(record.employmentType)
          ? record.employmentType.join(", ")
          : typeof record.employmentType === "string"
            ? record.employmentType
            : "";

        return {
          role: typeof record.title === "string" ? record.title.trim() : "",
          company: typeof org?.name === "string" ? org.name.trim() : "",
          location: locationParts.join(", "),
          employmentType: employment,
          description: cleanDesc,
        };
      }
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }
  return {};
}

/**
 * Extracts structured job fields from a public HTML page using JSON-LD JobPosting
 * when present, falling back to semantic HTML text and deterministic heuristics.
 */
export function extractJobFromHtml(html: string, jobUrl: string): ExtractedJobData {
  const $ = cheerio.load(html);
  const jsonLd = parseJsonLdJobPosting($);

  const pageTitle = $("h1").first().text().trim() || $("meta[property='og:title']").attr("content")?.trim() || $("title").text().trim();
  const ogSiteName = $("meta[property='og:site_name']").attr("content")?.trim() || "";

  $("script, style, noscript, nav, footer, header, svg, iframe").remove();
  const readableText = $("main, article, [role='main'], body")
    .first()
    .text()
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const textFallback = extractJobFromText(
    [pageTitle, ogSiteName ? `Company: ${ogSiteName}` : "", readableText].filter(Boolean).join("\n"),
    "URL",
    jobUrl,
  );

  let fallbackCompany = textFallback.company;
  let fallbackRole = textFallback.role;
  if (!fallbackCompany && ogSiteName) {
    fallbackCompany = ogSiteName;
  }
  if (!fallbackRole && pageTitle) {
    fallbackRole = pageTitle.split(/[|–—]/)[0]?.trim() ?? "";
  }

  return {
    company: (jsonLd.company || fallbackCompany).slice(0, 160),
    role: (jsonLd.role || fallbackRole).slice(0, 200),
    description: (jsonLd.description || readableText).slice(0, 20_000),
    location: (jsonLd.location || textFallback.location).slice(0, 200),
    employmentType: (jsonLd.employmentType || textFallback.employmentType).slice(0, 100),
    experienceLevel: textFallback.experienceLevel.slice(0, 100),
    salaryRange: textFallback.salaryRange.slice(0, 120),
    jobUrl,
    rawText: readableText.slice(0, 20_000),
    sourceType: "URL",
  };
}
