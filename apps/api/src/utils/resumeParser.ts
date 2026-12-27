import { createRequire } from "node:module";
import { AppError } from "./appError.js";

const require = createRequire(import.meta.url);

interface PdfParseResult {
  text?: string;
}

type PdfParseFn = (dataBuffer: Uint8Array) => Promise<PdfParseResult>;

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
}

interface PdfJsAnnotation {
  url?: string;
  unsafeUrl?: string;
  rect?: number[];
}

interface PdfJsPage {
  getAnnotations(): Promise<PdfJsAnnotation[]>;
  getTextContent(): Promise<{ items: PdfJsTextItem[] }>;
}

interface PdfJsDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPage>;
}

interface PdfJsModule {
  disableWorker?: boolean;
  getDocument(data: Uint8Array): Promise<PdfJsDocument>;
}

export interface PdfLineLink {
  lineText: string;
  url: string;
}

export interface ExtractedPdfDocument {
  text: string;
  lineLinks: PdfLineLink[];
}

export interface ParsedResumeData {
  personal: {
    fullName: string | null;
    email: string | null;
    phone: string | null;
    location: string | null;
  };
  summary: string;
  skills: string[];
  education: Array<{
    institution: string;
    degree: string;
    fieldOfStudy: string;
    startDate: Date | null;
    endDate: Date | null;
    description: string | null;
  }>;
  projects: Array<{
    name: string;
    description: string;
    technologies: string[];
    projectUrl: string | null;
    githubUrl: string | null;
  }>;
  experience: Array<{
    company: string;
    designation: string;
    description: string;
    startDate: Date | null;
    endDate: Date | null;
  }>;
  unclassified?: string[];
}

const KNOWN_SKILLS = [
  "TypeScript",
  "JavaScript",
  "React.js",
  "React",
  "Next.js",
  "Node.js",
  "Express.js",
  "Express",
  "Socket.io",
  "WebSockets",
  "PostgreSQL",
  "Prisma",
  "GraphQL",
  "REST",
  "Tailwind CSS",
  "HTML",
  "CSS",
  "Python",
  "Java",
  "C++",
  "Go",
  "Rust",
  "SQL",
  "Docker",
  "Kubernetes",
  "AWS",
  "GCP",
  "Azure",
  "Redis",
  "MongoDB",
  "MySQL",
  "Firebase",
  "Pinecone",
  "Git",
  "GitHub",
  "Postman",
  "CI/CD",
  "Vercel",
  "Render",
  "Jest",
  "Vitest",
  "Playwright",
  "Zod",
  "MERN Stack",
  "GenAI",
  "OAuth 2.0",
  "JWT",
  "LangChain.js",
  "LangChain",
  "LangGraph.js",
  "LangGraph",
  "FastAPI",
  "Flask",
  "Django",
];

function isValidPdfBuffer(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

function sanitizeHttpUrl(rawUrl: string): string | null {
  const cleaned = rawUrl.replace(/[.,;)\]]+$/, "").trim();
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function extractEmbeddedLineLinks(buffer: Buffer): Promise<PdfLineLink[]> {
  let doc: { numPages: number; getPage: (n: number) => Promise<{ getAnnotations: () => Promise<Array<{ url?: string; unsafeUrl?: string; rect?: number[] }>>; getTextContent: () => Promise<{ items: Array<{ str?: string; transform?: number[] }> }> }>; destroy?: () => Promise<void> | void } | undefined;
  try {
    const pdfjs = require("pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js") as PdfJsModule;
    pdfjs.disableWorker = true;
    doc = (await pdfjs.getDocument(Uint8Array.from(buffer))) as typeof doc;
    if (!doc) return [];
    const links: PdfLineLink[] = [];

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const [annotations, textContent] = await Promise.all([
        page.getAnnotations(),
        page.getTextContent(),
      ]);

      const urlAnnotations = annotations
        .map((a) => ({
          url: sanitizeHttpUrl(a.url ?? a.unsafeUrl ?? ""),
          x: a.rect?.[0] ?? 0,
          y: a.rect?.[1] ?? 0,
        }))
        .filter((a): a is { url: string; x: number; y: number } => Boolean(a.url))
        .sort((a, b) => b.y - a.y || a.x - b.x);

      for (const annot of urlAnnotations) {
        const nearbyItems = textContent.items
          .filter((item) => Math.abs((item.transform?.[5] ?? 0) - annot.y) < 8)
          .sort((a, b) => (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0));
        const lineText = nearbyItems
          .map((item) => item.str ?? "")
          .join("")
          .trim();

        if (lineText) {
          links.push({ lineText, url: annot.url });
        }
      }
    }

    return links;
  } catch {
    // Graceful degradation: plain text parsing still succeeds if annotation metadata is unreadable
    return [];
  } finally {
    try {
      await doc?.destroy?.();
    } catch {
      // ignore pdf.js cleanup errors
    }
  }
}

export async function extractPdfDocumentData(buffer: Buffer): Promise<ExtractedPdfDocument> {
  if (!isValidPdfBuffer(buffer)) {
    throw new AppError(400, "INVALID_PDF_FILE", "Uploaded file is not a valid PDF document");
  }

  try {
    const pdfParse = require("pdf-parse/lib/pdf-parse.js") as PdfParseFn;
    const standaloneBytes = Uint8Array.from(buffer);
    const [result, lineLinks] = await Promise.all([
      pdfParse(standaloneBytes),
      extractEmbeddedLineLinks(buffer),
    ]);
    return {
      text: (result.text ?? "").replace(/\r\n/g, "\n").trim(),
      lineLinks,
    };
  } catch {
    throw new AppError(400, "PDF_PARSE_FAILED", "Could not extract text from the uploaded PDF");
  }
}

function splitSections(text: string): Record<string, string[]> {
  // Check projects BEFORE experience so headings like "Project Experience" map to projects.
  const headings: Array<{ key: string; regex: RegExp }> = [
    {
      key: "summary",
      regex: /^(?:summary|professional summary|career summary|about(?: me)?|objective|profile)\s*:?$/i,
    },
    {
      key: "skills",
      regex:
        /^(?:skills|technical skills|technologies|core skills|skills\s*(?:&|and|\/)\s*tools|tech stack|stack)\s*:?$/i,
    },
    {
      key: "projects",
      regex:
        /^(?:projects?|personal projects?|academic projects?|key projects?|selected projects?|technical projects?|software projects?|featured projects?|notable projects?|relevant projects?|engineering projects?|development projects?|major projects?|project work|project experience|projects?\s*(?:&|and|\/)\s*(?:open source|publications|achievements))\s*(?:\(\d+\))?\s*:?$/i,
    },
    {
      key: "experience",
      regex:
        /^(?:experience|work experience|professional experience|work history|employment(?: history)?|career history|internships?|internship experience|industrial experience|relevant experience|industry experience|work experience\s*(?:&|and|\/)\s*internships?|experience\s*(?:&|and|\/)\s*internships?|internships?\s*(?:&|and|\/)\s*(?:work )?experience)\s*:?$/i,
    },
    {
      key: "education",
      regex: /^(?:education|academic background|academics|qualifications)\s*:?$/i,
    },
    {
      key: "other",
      regex: /^(?:certifications?|awards?|achievements?|publications?|languages|interests|hobbies)\s*:?$/i,
    },
  ];

  const sections: Record<string, string[]> = { header: [] };
  let currentKey = "header";

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    // Normalize decorative separators and optional section numbers (e.g. "02. PROJECTS")
    const normalizedHeading = line
      .replace(/^(?:\d+\s*[.)]\s*)/, "")
      .replace(/^[\s\-_=•*–—:]+|[\s\-_=•*–—:]+$/g, "")
      .trim();
    const matched = headings.find((h) => h.regex.test(normalizedHeading));
    if (matched) {
      currentKey = matched.key;
      if (!sections[currentKey]) sections[currentKey] = [];
      continue;
    }

    const bucket = sections[currentKey] ?? [];
    bucket.push(line);
    sections[currentKey] = bucket;
  }

  return sections;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

function parseYearToDate(dateText: string | undefined): Date | null {
  if (!dateText) return null;
  if (/present|current|ongoing/i.test(dateText)) return null;
  const monthYear =
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+((?:19|20)\d{2})\b/i.exec(
      dateText,
    );
  if (monthYear) {
    const month = MONTH_MAP[monthYear[1]!.slice(0, 3).toLowerCase()] ?? "01";
    return new Date(`${monthYear[2]}-${month}-01T00:00:00.000Z`);
  }
  const yearMatch = /\b(19|20)\d{2}\b/.exec(dateText);
  if (!yearMatch) return null;
  return new Date(`${yearMatch[0]}-01-01T00:00:00.000Z`);
}

function extractDateTokens(line: string): string[] {
  return (
    line.match(
      /(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2}|\bpresent\b|\bcurrent\b|\bongoing\b/gi,
    ) ?? []
  );
}

/**
 * Peels a trailing date range even when PDF text extraction drops whitespace
 * before the month name (e.g. "Software Engineering InternJune 2023 – August 2023").
 */
function splitTrailingDateRange(line: string): {
  text: string;
  startDate: Date | null;
  endDate: Date | null;
  rawRange: string | null;
} {
  const month = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+";
  const year = "(?:19|20)\\d{2}";
  const end = `(?:${month})?(?:${year}|Present|Current|Ongoing|present|current|ongoing)`;
  const smashedRangeRegex = new RegExp(
    `(${month}${year}\\s*[–—-]\\s*${end}|${year}\\s*[–—-]\\s*${end})\\s*$`,
  );
  const match = smashedRangeRegex.exec(line);
  if (match?.[1]) {
    const rawRange = match[1].trim();
    const text = line.slice(0, match.index).replace(/[\s|–—-]+$/, "").trim();
    const tokens = extractDateTokens(rawRange);
    return {
      text,
      startDate: parseYearToDate(tokens[0]),
      endDate: parseYearToDate(tokens[1]),
      rawRange,
    };
  }

  return { text: line.trim(), startDate: null, endDate: null, rawRange: null };
}

function splitCompanyAndLocation(line: string): { company: string; location: string | null } {
  const pipeParts = line.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  if (pipeParts.length >= 2) {
    return { company: pipeParts[0]!, location: pipeParts.slice(1).join(", ") };
  }

  const trimmed = line.trim();
  // Prefer splitting right after common corporate suffixes when PDF drops whitespace
  // e.g. "VerveGen Tech Pvt LtdDehradun, India"
  const corpSuffixMatch =
    /^(.+?\b(?:Pvt\.?\s*Ltd\.?|Ltd\.?|Inc\.?|LLC|LLP|Corp\.?|Corporation|Technologies|Solutions|Systems|Group|Labs))\s*([A-Z][a-zA-Z.-]+(?:\s+[A-Z][a-zA-Z.-]+)?,\s*[A-Za-z\s.-]+)$/.exec(
      trimmed,
    );
  if (corpSuffixMatch?.[1] && corpSuffixMatch?.[2]) {
    return { company: corpSuffixMatch[1].trim(), location: corpSuffixMatch[2].trim() };
  }

  // Fallback for camelCase boundary without spaces in the city name (e.g. "AcmeDehradun, India")
  const smashedLoc = /^(.+[a-z])([A-Z][a-zA-Z.-]+,\s*[A-Za-z\s.-]+)$/.exec(trimmed);
  if (smashedLoc?.[1] && smashedLoc?.[2]) {
    return { company: smashedLoc[1].trim(), location: smashedLoc[2].trim() };
  }

  return { company: trimmed, location: null };
}

function splitDegreeAndField(rawDegree: string): { degree: string; fieldOfStudy: string } {
  const match = /^(.+?)\s+in\s+(.+)$/i.exec(rawDegree.trim());
  if (match?.[1] && match?.[2]) {
    return { degree: match[1].trim(), fieldOfStudy: match[2].trim() };
  }
  return { degree: rawDegree.trim() || "Degree", fieldOfStudy: "General Studies" };
}

function extractUrlsFromText(blockText: string): {
  githubUrl: string | null;
  projectUrl: string | null;
} {
  const rawUrls = blockText.match(/https?:\/\/[^\s,;)>\]]+/gi) ?? [];
  return classifyProjectUrls(rawUrls);
}

function classifyProjectUrls(urls: string[]): {
  githubUrl: string | null;
  projectUrl: string | null;
} {
  let githubUrl: string | null = null;
  let projectUrl: string | null = null;

  for (const raw of urls) {
    const safe = sanitizeHttpUrl(raw);
    if (!safe) continue;
    if (/^https?:\/\/(www\.)?github\.com\//i.test(safe)) {
      if (!githubUrl) githubUrl = safe;
    } else if (!/linkedin\.com|mailto:|leetcode\.com|neetcode\.io/i.test(safe)) {
      if (!projectUrl) projectUrl = safe;
    }
  }

  return { githubUrl, projectUrl };
}

function normalizeForLinkMatch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findLineLinksForBlock(
  header: string,
  blockLines: string[],
  projectName: string,
  lineLinks: PdfLineLink[],
): string[] {
  const normName = normalizeForLinkMatch(projectName);
  const candidateLines = [header, ...blockLines].map(normalizeForLinkMatch).filter(Boolean);
  if (candidateLines.length === 0) return [];

  const matched: string[] = [];
  for (const entry of lineLinks) {
    const normEntry = normalizeForLinkMatch(entry.lineText);
    if (!normEntry) continue;

    const matchesAnyLine = candidateLines.some((normLine) => {
      if (normLine === normEntry) return true;
      const prefixLen = Math.min(20, normLine.length, normEntry.length);
      return (
        prefixLen >= Math.min(6, Math.max(normName.length, 4)) &&
        (normLine.startsWith(normEntry.slice(0, prefixLen)) ||
          normEntry.startsWith(normLine.slice(0, prefixLen))) &&
        (!normName || normLine.includes(normName) || normEntry.includes(normName) || normLine === normEntry)
      );
    });

    if (matchesAnyLine) {
      matched.push(entry.url);
    }
  }
  return matched;
}

function extractPersonalInfo(headerLines: string[]): ParsedResumeData["personal"] {
  const headerText = headerLines.join("\n");
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(headerText)?.[0]?.toLowerCase() ?? null;
  const phone =
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)\d{3,5}[\s.-]?\d{3,4}/.exec(
      headerText,
    )?.[0]?.trim() ?? null;

  let fullName: string | null = null;
  let location: string | null = null;

  for (const line of headerLines.slice(0, 6)) {
    const hasEmailOrPhone = /@|https?:|\+?\d{7,}/i.test(line);
    if (!fullName && !hasEmailOrPhone && /^[A-Za-z][A-Za-z .'-]{2,60}$/.test(line)) {
      fullName = line;
      continue;
    }
    const locMatch = /^(?:location|address)\s*[:\-]\s*(.+)$/i.exec(line);
    if (locMatch?.[1]) {
      location = locMatch[1].trim();
      continue;
    }
    // Check pipe-delimited contact line segments (e.g. "Dehradun, India | +91-... | email@...")
    if (!location && line.includes("|")) {
      for (const segment of line.split("|").map((s) => s.trim())) {
        if (
          segment.includes(",") &&
          segment.length <= 50 &&
          !/@|https?:|\d{5,}|linkedin|github|portfolio|leetcode|neetcode/i.test(segment)
        ) {
          location = segment;
          break;
        }
      }
      continue;
    }
    if (!location && /,/.test(line) && !/@|https?:|\d{5,}/.test(line) && line.length <= 60) {
      location = line;
    }
  }

  return { fullName, email, phone, location };
}

function isBulletLine(line: string): boolean {
  return /^[–—\-•*▪◦]\s*\S/.test(line);
}

function stripBullet(line: string): string {
  return line.replace(/^[–—\-•*▪◦]\s*/, "").trim();
}

function isExperienceLineHeuristic(line: string): boolean {
  return /\b(intern|internship|trainee|apprentice|co[\s-]?op|developer at|engineer at|analyst at|employed|pvt\.?\s*ltd|inc\.?|llc|llp)\b/i.test(
    line,
  );
}

function isStandaloneDateRangeLine(line: string): {
  startDate: Date | null;
  endDate: Date | null;
} | null {
  const trimmed = line.trim();
  const parsed = splitTrailingDateRange(trimmed);
  if (parsed.rawRange && !parsed.text) {
    return { startDate: parsed.startDate, endDate: parsed.endDate };
  }
  return null;
}

function isLinkLabelOnlyLine(line: string): boolean {
  const normalized = line.replace(/[|•·/\s-]+/g, " ").trim();
  return /^(?:(?:github|live|live demo|demo|repo|repository|website|deployed|link)\s*)+$/i.test(
    normalized,
  );
}

function isLikelyProjectLineInExperience(line: string): boolean {
  if (isExperienceLineHeuristic(line)) return false;
  if (isLinkLabelOnlyLine(line)) return true;
  if (/\b(?:github|live|demo|repo)\s*\|\s*(?:github|live|demo|repo)\b/i.test(line)) return true;
  if (/https?:\/\/(?:www\.)?github\.com\//i.test(line)) return true;
  return false;
}

function looksLikeTechStackLine(line: string): boolean {
  if (/^(?:tech(?:nologies)?|stack|tools|built with)\s*[:\-]/i.test(line)) return true;
  const commaParts = line.split(",").map((p) => p.trim()).filter(Boolean);
  if (commaParts.length >= 3) {
    const matchedTech = matchSkillsInText(line);
    if (matchedTech.length >= 2) return true;
  }
  return false;
}

function hasProjectHeaderShape(
  line: string,
  lineLinks: PdfLineLink[],
  previousBlockHasContent: boolean,
): boolean {
  if (isBulletLine(line)) return false;
  if (/^https?:\/\//i.test(line)) return false;
  if (isLinkLabelOnlyLine(line)) return false;
  if (/^(?:github|repo|live|demo|url|links?|tech(?:nologies)?|stack)\s*[:\-]/i.test(line)) {
    return false;
  }

  // Contains inline link labels like "Project Name ... GitHub | Live"
  if (
    /\b(?:github|live|demo|repo)\s*\|\s*(?:github|live|demo|repo)\b/i.test(line) &&
    !isLinkLabelOnlyLine(line)
  ) {
    return true;
  }

  // Contains a pipe separator AND begins with a short title (excludes wrapped bullet prose)
  if (line.includes("|") && /^[A-Z0-9][A-Za-z0-9.+#_\s-]{1,60}\|/.test(line)) return true;

  // Matches embedded PDF hyperlink annotation line directly (when it also has a project title)
  const normLine = normalizeForLinkMatch(line);
  if (normLine.length >= 6) {
    const hasMatchingAnnot = lineLinks.some((link) => {
      const normAnnot = normalizeForLinkMatch(link.lineText);
      const len = Math.min(20, normLine.length, normAnnot.length);
      return (
        len >= 8 &&
        (normLine.startsWith(normAnnot.slice(0, len)) || normAnnot.startsWith(normLine.slice(0, len)))
      );
    });
    if (hasMatchingAnnot) return true;
  }

  // Short title - Subtitle format (supports dotted names like Tracker.io)
  if (/^[A-Z][A-Za-z0-9.+#_-]*(?:\s+[A-Za-z0-9.+#_-]+){0,3}\s+[–—-]\s+[A-Z]/.test(line)) {
    return true;
  }

  // Standalone short heading after a previous project already accumulated bullets/tech/links
  if (
    previousBlockHasContent &&
    !looksLikeTechStackLine(line) &&
    !/[.!?]$/.test(line) &&
    /^[A-Z][A-Za-z0-9.+#_-]{1,40}(?:\s+[A-Za-z0-9.+#_-]{1,30}){0,3}$/.test(line)
  ) {
    return true;
  }

  return false;
}

const CASE_SENSITIVE_SKILLS = new Set(["Render", "Go", "OS", "REST"]);

function matchSkillsInText(text: string): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase();
  for (const known of KNOWN_SKILLS) {
    // Skip redundant bare alias if more specific version was already matched (e.g. React.js -> React)
    if (known === "React" && found.includes("React.js")) continue;
    if (known === "Express" && found.includes("Express.js")) continue;
    if (known === "LangChain" && found.includes("LangChain.js")) continue;
    if (known === "LangGraph" && found.includes("LangGraph.js")) continue;

    const escaped = known.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const isCaseSensitive = CASE_SENSITIVE_SKILLS.has(known);
    const haystack = isCaseSensitive ? text : lower;
    const needle = isCaseSensitive ? escaped : escaped.toLowerCase();
    const regex = new RegExp(`(^|[^a-zA-Z0-9])${needle}([^a-zA-Z0-9]|$)`);
    if (regex.test(haystack)) found.push(known);
  }
  return found;
}

function cleanLinkSuffixes(text: string): string {
  return text
    .replace(/(?:GitHub|Live|Demo|Repo)\s*\|\s*(?:GitHub|Live|Demo|Repo)\s*$/i, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[|\s,-]+$/, "")
    .trim();
}

/**
 * Deterministic structured resume parser.
 * Supports embedded PDF hyperlink annotations matched per project line, en-dash
 * bullets without trailing spaces, smashed 2-line Education/Experience headers,
 * strict Experience vs. Projects separation, and zero hallucinated fields.
 */
export function parseResumeText(rawText: string, lineLinks: PdfLineLink[] = []): ParsedResumeData {
  const text = rawText.replace(/\r\n/g, "\n").trim();
  const sections = splitSections(text);
  const personal = extractPersonalInfo(sections.header ?? []);

  // Summary
  const summary = (sections.summary ?? []).join(" ").slice(0, 1500);

  // Skills: explicit skills section tokens (preserving CI/CD, UI/UX) + known keywords
  const skillSet = new Map<string, string>();
  const addSkill = (raw: string) => {
    const cleaned = raw.trim();
    if (
      cleaned.length < 2 ||
      cleaned.length > 50 ||
      /^(skills|languages|frameworks|tools)$/i.test(cleaned)
    ) {
      return;
    }
    const key = cleaned.toLowerCase();
    if (!skillSet.has(key)) skillSet.set(key, cleaned);
  };

  for (const rawLine of sections.skills ?? []) {
    const withoutLabel = rawLine.replace(/^[A-Za-z\s&/]+:\s*/, "").trim();
    for (const token of withoutLabel.split(/[,|•·;]+|\s+\/\s+/)) {
      addSkill(token.replace(/^[–—\-*]\s*/, ""));
    }
  }
  for (const known of matchSkillsInText(text)) {
    const key = known.toLowerCase();
    // Avoid duplicating bare aliases when a qualified version is already present
    const existingKeys = Array.from(skillSet.keys());
    if (
      (key === "react" && skillSet.has("react.js")) ||
      (key === "express" && skillSet.has("express.js")) ||
      (key === "langchain" && skillSet.has("langchain.js")) ||
      (key === "langgraph" && skillSet.has("langgraph.js")) ||
      (key === "javascript" && existingKeys.some((k) => k.startsWith("javascript"))) ||
      (key === "rest" && existingKeys.some((k) => k.startsWith("restful")))
    ) {
      continue;
    }
    addSkill(known);
  }

  // Education (supports 2-line Degree+Date / Institution|Location+CGPA blocks and pipe-delimited single lines)
  const education: ParsedResumeData["education"] = [];
  const eduLines = sections.education ?? [];
  let pendingDegree: {
    degree: string;
    fieldOfStudy: string;
    startDate: Date | null;
    endDate: Date | null;
    rawHeader: string;
  } | null = null;

  for (const line of eduLines) {
    if (isBulletLine(line)) {
      if (education.length > 0) {
        const last = education[education.length - 1]!;
        last.description = `${last.description ?? ""} ${stripBullet(line)}`.trim().slice(0, 500);
      }
      continue;
    }

    const withDate = splitTrailingDateRange(line);
    const hasDegreeKeyword =
      /\b(bachelor|master|diploma|b\.?\s*tech|m\.?\s*tech|b\.?\s*s\.?|m\.?\s*s\.?|b\.?\s*e\.?|m\.?\s*e\.?|ph\.?\s*d|associate|high school)\b/i.test(
        withDate.text,
      );
    const hasInstitutionKeyword =
      /\b(university|college|institute|school|polytechnic|academy)\b/i.test(line);

    // 2-line format line 1: Degree + field + trailing date range
    if (hasDegreeKeyword && !hasInstitutionKeyword && withDate.rawRange) {
      if (pendingDegree) {
        education.push({
          institution: pendingDegree.rawHeader.slice(0, 200),
          degree: pendingDegree.degree.slice(0, 120),
          fieldOfStudy: pendingDegree.fieldOfStudy.slice(0, 150),
          startDate: pendingDegree.startDate,
          endDate: pendingDegree.endDate,
          description: null,
        });
      }
      const { degree, fieldOfStudy } = splitDegreeAndField(withDate.text);
      pendingDegree = {
        degree,
        fieldOfStudy,
        startDate: withDate.startDate,
        endDate: withDate.endDate,
        rawHeader: line,
      };
      continue;
    }

    // 2-line format line 2: Institution | Location [CGPA: ...]
    if (pendingDegree) {
      const scoreMatch = /(CGPA|GPA|Percentage|Score|Grade)\s*:?\s*[^|\n]+$/i.exec(line);
      const scoreText = scoreMatch ? scoreMatch[0].trim() : null;
      const lineWithoutScore = scoreMatch ? line.slice(0, scoreMatch.index).trim() : line;
      const { company: institution, location } = splitCompanyAndLocation(lineWithoutScore);
      const descParts = [location, scoreText].filter(Boolean);

      education.push({
        institution: institution.slice(0, 200),
        degree: pendingDegree.degree.slice(0, 120),
        fieldOfStudy: pendingDegree.fieldOfStudy.slice(0, 150),
        startDate: pendingDegree.startDate,
        endDate: pendingDegree.endDate,
        description: descParts.length > 0 ? descParts.join(" | ").slice(0, 500) : null,
      });
      pendingDegree = null;
      continue;
    }

    // Fallback: single-line pipe/dash-separated education line
    const dateTokens = extractDateTokens(line);
    const parts = line
      .split(/\s*[|–—]\s*|\s+-\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      education.push({
        institution: parts[0]!.slice(0, 200),
        degree: (parts[1] ?? "Degree").slice(0, 120),
        fieldOfStudy: (parts[2] ?? "General Studies").slice(0, 150),
        startDate: parseYearToDate(dateTokens[0]),
        endDate: parseYearToDate(dateTokens[1]),
        description: line.slice(0, 500),
      });
    } else if (line.length > 5 && education.length === 0) {
      education.push({
        institution: line.slice(0, 200),
        degree: "Degree",
        fieldOfStudy: "General Studies",
        startDate: parseYearToDate(dateTokens[0]),
        endDate: parseYearToDate(dateTokens[1]),
        description: null,
      });
    }
  }

  if (pendingDegree) {
    education.push({
      institution: pendingDegree.rawHeader.slice(0, 200),
      degree: pendingDegree.degree.slice(0, 120),
      fieldOfStudy: pendingDegree.fieldOfStudy.slice(0, 150),
      startDate: pendingDegree.startDate,
      endDate: pendingDegree.endDate,
      description: null,
    });
  }

  // Experience & Internships (strictly separate from Projects)
  const experience: ParsedResumeData["experience"] = [];
  const projects: ParsedResumeData["projects"] = [];
  const unclassified: string[] = [];
  let awaitingCompany = false;
  let awaitingDateRange = false;

  const isCorporateName = (value: string): boolean =>
    /\b(?:Pvt\.?\s*Ltd\.?|Ltd\.?|Inc\.?|LLC|LLP|Corp\.?|Corporation|Technologies|Solutions|Systems|Group|Labs)\b/i.test(
      value,
    );

  const isRoleTitle = (value: string): boolean =>
    /\b(?:intern|internship|engineer|developer|architect|analyst|manager|lead|consultant|trainee|apprentice|specialist|associate|fellow)\b/i.test(
      value,
    );

  for (const line of sections.experience ?? []) {
    if (isBulletLine(line)) {
      awaitingCompany = false;
      awaitingDateRange = false;
      if (experience.length > 0) {
        const last = experience[experience.length - 1]!;
        const bulletText = stripBullet(line);
        last.description = last.description
          ? `${last.description}\n- ${bulletText}`.trim().slice(0, 2500)
          : `- ${bulletText}`.slice(0, 2500);
      } else {
        unclassified.push(line);
      }
      continue;
    }

    // Never classify lines with project indicators as employment
    if (isLikelyProjectLineInExperience(line)) {
      awaitingCompany = false;
      awaitingDateRange = false;
      unclassified.push(line);
      continue;
    }

    // Standalone date range line directly after Role/Company line (e.g. "June 2023 – August 2023")
    const standaloneDate = isStandaloneDateRangeLine(line);
    if (standaloneDate && experience.length > 0) {
      const last = experience[experience.length - 1]!;
      if (!last.startDate && !last.endDate) {
        last.startDate = standaloneDate.startDate;
        last.endDate = standaloneDate.endDate;
        awaitingDateRange = false;
        continue;
      }
    }

    // 2-line format line 2: Company [Location] directly beneath Role + Date
    if (awaitingCompany && experience.length > 0) {
      const last = experience[experience.length - 1]!;
      const { company } = splitCompanyAndLocation(line);
      last.company = company.slice(0, 160);
      awaitingCompany = false;
      awaitingDateRange = !last.startDate && !last.endDate;
      continue;
    }

    // 2-line format line 1: Role + smashed trailing date range (e.g. "Software Engineering InternJune 2023 – August 2023")
    const withDate = splitTrailingDateRange(line);
    if (withDate.rawRange && withDate.text && !/[|@]| at /i.test(withDate.text)) {
      experience.push({
        designation: withDate.text.slice(0, 160),
        company: "",
        description: "",
        startDate: withDate.startDate,
        endDate: withDate.endDate,
      });
      awaitingCompany = true;
      awaitingDateRange = false;
      continue;
    }

    const parts = line
      .split(/\s+[|@–—-]\s+|\s+at\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    const dateTokens = extractDateTokens(line);

    if (parts.length >= 2 && (isExperienceLineHeuristic(line) || dateTokens.length >= 1)) {
      const firstIsCompany = isCorporateName(parts[0]!) && !isRoleTitle(parts[0]!);
      const designation = firstIsCompany ? parts[1]! : parts[0]!;
      const company = firstIsCompany ? parts[0]! : parts[1]!;
      const cleanCompany = splitCompanyAndLocation(company).company;

      experience.push({
        designation: designation.slice(0, 160),
        company: cleanCompany.slice(0, 160),
        description: "",
        startDate: parseYearToDate(dateTokens[0]),
        endDate: parseYearToDate(dateTokens[1]),
      });
      awaitingCompany = false;
      awaitingDateRange = dateTokens.length === 0;
    } else if (experience.length > 0 && !awaitingDateRange && line.length > 2) {
      // Continuation line of previous bullet
      const last = experience[experience.length - 1]!;
      last.description = `${last.description} ${line}`.trim().slice(0, 2500);
    } else {
      unclassified.push(line);
    }
  }

  // Never keep incomplete experience entries without both designation and company (no fake companies)
  const validExperience = experience.filter((exp) => {
    if (!exp.company.trim() || !exp.designation.trim()) {
      if (exp.designation.trim()) unclassified.push(exp.designation.trim());
      return false;
    }
    return true;
  });

  // Projects: group each project header + its following bullet/continuation/link lines
  // into an isolated block so URLs from Project A NEVER leak into Project B.
  const projectBlocks: Array<{ header: string; lines: string[] }> = [];
  for (const line of sections.projects ?? []) {
    const currentBlock = projectBlocks[projectBlocks.length - 1];
    const previousBlockHasContent = Boolean(currentBlock && currentBlock.lines.length > 0);

    if (
      projectBlocks.length === 0 ||
      hasProjectHeaderShape(line, lineLinks, previousBlockHasContent)
    ) {
      if (!isBulletLine(line) && !/^https?:\/\//i.test(line) && !isLinkLabelOnlyLine(line)) {
        projectBlocks.push({ header: line, lines: [] });
        continue;
      }
    }
    if (projectBlocks.length > 0) {
      projectBlocks[projectBlocks.length - 1]!.lines.push(line);
    }
  }

  for (const block of projectBlocks) {
    const cleanHeader = cleanLinkSuffixes(block.header);
    const headerParts = cleanHeader
      .split(/\s+[|:–—-]\s+|\s*\|\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    const projectName = (headerParts[0] ?? "").trim();
    if (projectName.length < 2) continue;

    // Collect URLs strictly from THIS project's header/block annotations and THIS block's text
    const blockText = [cleanHeader, ...block.lines].join(" ");
    const inlineUrls = extractUrlsFromText([block.header, ...block.lines].join(" "));
    const annotUrls = classifyProjectUrls(
      findLineLinksForBlock(block.header, block.lines, projectName, lineLinks),
    );
    const githubUrl = annotUrls.githubUrl ?? inlineUrls.githubUrl;
    const projectUrl = annotUrls.projectUrl ?? inlineUrls.projectUrl;

    // Guard against internships accidentally placed under an ambiguous Projects section
    if (isExperienceLineHeuristic(block.header) && !githubUrl && !projectUrl) {
      const parts = block.header
        .split(/\s+[|@–—-]\s+|\s+at\s+/i)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        const dateTokens = extractDateTokens(block.header);
        validExperience.push({
          designation: parts[0]!.slice(0, 160),
          company: parts[1]!.slice(0, 160),
          description: block.lines.map(stripBullet).join(" ").slice(0, 2500),
          startDate: parseYearToDate(dateTokens[0]),
          endDate: parseYearToDate(dateTokens[1]),
        });
        continue;
      }
    }

    // Preserve subtitle + clean bullet lines without smashing bullets into a wall of text.
    const cleanHeaderTitle = headerParts
      .slice(1)
      .filter((part) => !looksLikeTechStackLine(part))
      .join(" — ")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    const bullets: string[] = [];
    for (const rawLine of block.lines) {
      if (/^https?:\/\//i.test(rawLine) || isLinkLabelOnlyLine(rawLine)) continue;
      if (isBulletLine(rawLine)) {
        const cleaned = cleanLinkSuffixes(stripBullet(rawLine));
        if (cleaned) bullets.push(cleaned);
      } else {
        const cleaned = cleanLinkSuffixes(rawLine);
        if (!cleaned) continue;
        if (bullets.length > 0) {
          bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} ${cleaned}`.trim();
        } else {
          bullets.push(cleaned);
        }
      }
    }

    const formattedDesc = [
      cleanHeaderTitle || null,
      bullets.length > 0 ? bullets.map((b) => `- ${b}`).join("\n") : null,
    ]
      .filter(Boolean)
      .join("\n")
      .replace(/https?:\/\/\S+/gi, "")
      .trim();

    projects.push({
      name: projectName.slice(0, 160),
      description: (formattedDesc || projectName).slice(0, 2000),
      technologies: matchSkillsInText(blockText).slice(0, 15),
      projectUrl,
      githubUrl,
    });
  }

  return {
    personal,
    summary,
    skills: Array.from(skillSet.values()).slice(0, 50),
    education: education.slice(0, 10),
    projects: projects.slice(0, 15),
    experience: validExperience.slice(0, 15),
    ...(unclassified.length > 0 ? { unclassified: unclassified.slice(0, 20) } : {}),
  };
}
