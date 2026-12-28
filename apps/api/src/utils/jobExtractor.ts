import type {
  ExtractedJobData,
  JobExtractedDetailsDTO,
  JobRecruiterContactDTO,
  JobSourceType,
} from "@applyflow/shared";
import * as cheerio from "cheerio";

const EMPLOYMENT_TYPE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Full-time", regex: /\b(full[\s-]?time|permanent)\b/i },
  { label: "Part-time", regex: /\b(part[\s-]?time)\b/i },
  { label: "Internship", regex: /\b(intern|internship|co[\s-]?op)\b/i },
  { label: "Contract", regex: /\b(contract|freelance|contractor|temp(?:orary)?)\b/i },
];

const WORK_MODE_PATTERNS: Array<{ label: "Remote" | "Hybrid" | "Onsite"; regex: RegExp }> = [
  { label: "Hybrid", regex: /\bhybrid\b/i },
  { label: "Remote", regex: /\b(?:fully\s+)?remote\b|\bwork\s+from\s+home\b|\bwfh\b/i },
  { label: "Onsite", regex: /\bon[\s-]?site\b|\bin[\s-]?office\b|\bwork\s+from\s+office\b/i },
];

const EXPERIENCE_LEVEL_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Intern", regex: /\b(internship|intern level|student)\b/i },
  { label: "Entry Level", regex: /\b(entry[\s-]?level|junior|new grad|graduate|fresher|0[\s-–]+2\s*years?)\b/i },
  { label: "Mid Level", regex: /\b(mid[\s-]?level|intermediate|2[\s-–]+5\s*years?|3\+?\s*years?)\b/i },
  { label: "Senior", regex: /\b(senior|sr\.?|5\+?\s*years?|6\+?\s*years?)\b/i },
  { label: "Staff / Lead", regex: /\b(staff|principal|lead|manager|director|head of)\b/i },
];

const SKILL_CATALOG: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "TypeScript", regex: /\btypescript\b/i },
  { label: "JavaScript", regex: /\bjavascript\b/i },
  { label: "Python", regex: /\bpython\b/i },
  { label: "Java", regex: /\bjava\b(?!script)/i },
  { label: "C++", regex: /\bc\+\+\b/i },
  { label: "Go", regex: /\bgolang\b|\bgo\s+(?:programming|developer|backend|services?)\b/i },
  { label: "Rust", regex: /\brust\b/i },
  { label: "React", regex: /\breact(?:\.js|js)?\b/i },
  { label: "Next.js", regex: /\bnext(?:\.js|js)\b/i },
  { label: "Vue.js", regex: /\bvue(?:\.js|js)?\b/i },
  { label: "Angular", regex: /\bangular\b/i },
  { label: "Tailwind CSS", regex: /\btailwind(?:\s+css)?\b/i },
  { label: "HTML/CSS", regex: /\bhtml5?\b|\bcss3?\b/i },
  { label: "Node.js", regex: /\bnode(?:\.js|js)?\b/i },
  { label: "Express.js", regex: /\bexpress(?:\.js|js)?\b/i },
  { label: "NestJS", regex: /\bnest(?:\.js|js)\b/i },
  { label: "Django", regex: /\bdjango\b/i },
  { label: "FastAPI", regex: /\bfastapi\b/i },
  { label: "Spring Boot", regex: /\bspring\s+boot\b/i },
  { label: "PostgreSQL", regex: /\bpostgres(?:ql)?\b/i },
  { label: "MySQL", regex: /\bmysql\b/i },
  { label: "MongoDB", regex: /\bmongo(?:db)?\b/i },
  { label: "Redis", regex: /\bredis\b/i },
  { label: "Prisma", regex: /\bprisma\b/i },
  { label: "SQL", regex: /\bsql\b/i },
  { label: "REST APIs", regex: /\brest(?:ful)?\s+apis?\b/i },
  { label: "GraphQL", regex: /\bgraphql\b/i },
  { label: "WebSockets / Socket.IO", regex: /\bsocket\.io\b|\bwebsockets?\b/i },
  { label: "OAuth / JWT", regex: /\boauth(?:\s*2\.0)?\b|\bjwt\b/i },
  { label: "Docker", regex: /\bdocker\b/i },
  { label: "Kubernetes", regex: /\bkubernetes\b|\bk8s\b/i },
  { label: "AWS", regex: /\baws\b|amazon web services/i },
  { label: "GCP", regex: /\bgcp\b|google cloud/i },
  { label: "Azure", regex: /\bazure\b/i },
  { label: "CI/CD", regex: /\bci\/cd\b|github actions|jenkins/i },
  { label: "Git", regex: /\bgit\b(?!hub|lab)/i },
  { label: "LangChain / LangGraph", regex: /\blangchain\b|\blanggraph\b/i },
  { label: "LLMs / GenAI", regex: /\bllms?\b|\bgenai\b|generative ai|\brag\b/i },
  { label: "OpenAI / Gemini", regex: /\bopenai\b|\bgemini\b/i },
  { label: "DSA / Algorithms", regex: /\bdata structures\b|\balgorithms?\b|\bdsa\b/i },
  { label: "System Design", regex: /\bsystem design\b|\bdistributed systems?\b/i },
  { label: "Testing (Vitest/Jest)", regex: /\bvitest\b|\bjest\b|\bplaywright\b|\bcypress\b/i },
];

const SALARY_REGEX =
  /(?:[$€£₹]\s?\d[\d,]*(?:\.\d+)?\s?(?:LPA|lakhs?|k|K|L|M|m)?(?:\s*[-–—to]+\s*[$€£₹]?\s?\d[\d,]*(?:\.\d+)?\s?(?:LPA|lakhs?|k|K|L|M|m)?)?(?:\s*(?:\/|per)\s*(?:year|yr|annum|month|mo|hour|hr))?|\b\d{1,3}\s*(?:[-–—to]+\s*\d{1,3}\s*)?(?:LPA|lakhs?\s*(?:per\s*annum)?)\b|\b\d{2,3}\s?k\s*[-–—to]+\s*\d{2,3}\s?k\b)/i;

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{3,5}\)?[\s\-]?)\d{3,5}[\s\-]?\d{3,5}\b/;
const LINKEDIN_REGEX = /https?:\/\/(?:[a-z0-9-]+\.)?linkedin\.com\/in\/[^\s,;|)]+/i;
const URL_REGEX = /https?:\/\/[^\s,;|)>]+/gi;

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

function detectWorkMode(text: string): string {
  for (const item of WORK_MODE_PATTERNS) {
    if (item.regex.test(text)) return item.label;
  }
  return "";
}

function detectExperienceRange(text: string): { min: number | null; max: number | null } {
  const rangeMatch = /\b(\d{1,2})\s*(?:[-–—]|to)\s*(\d{1,2})\s*\+?\s*years?(?:\s+of\s+experience)?\b/i.exec(text);
  if (rangeMatch?.[1] && rangeMatch[2]) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min && max <= 30) {
      return { min, max };
    }
  }
  const plusMatch = /\b(\d{1,2})\s*\+\s*years?(?:\s+of\s+experience)?\b/i.exec(text);
  if (plusMatch?.[1]) {
    const min = Number(plusMatch[1]);
    if (Number.isFinite(min) && min <= 30) {
      return { min, max: null };
    }
  }
  const exactMatch = /\bminimum\s+(\d{1,2})\s+years?\b|\bat\s+least\s+(\d{1,2})\s+years?\b/i.exec(text);
  const val = exactMatch?.[1] ?? exactMatch?.[2];
  if (val) {
    const min = Number(val);
    if (Number.isFinite(min) && min <= 30) {
      return { min, max: null };
    }
  }
  return { min: null, max: null };
}

function detectExperienceLevel(text: string, range: { min: number | null; max: number | null }): string {
  for (const item of EXPERIENCE_LEVEL_PATTERNS) {
    if (item.regex.test(text)) return item.label;
  }
  if (range.min !== null) {
    if (range.min === 0) return "Entry Level";
    if (range.min <= 3) return "Mid Level";
    if (range.min <= 6) return "Senior";
    return "Staff / Lead";
  }
  return "";
}

function detectSalaryRange(text: string): string {
  const match = SALARY_REGEX.exec(text);
  return match?.[0]?.trim() ?? "";
}

function extractSkillsFromText(text: string): string[] {
  if (!text.trim()) return [];
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const entry of SKILL_CATALOG) {
    if (entry.regex.test(text) && !seen.has(entry.label)) {
      seen.add(entry.label);
      skills.push(entry.label);
    }
  }
  return skills.slice(0, 20);
}

function splitSectionBullets(lines: string[], startMatchers: RegExp[], stopMatchers: RegExp[], maxItems = 10): string[] {
  let active = false;
  const items: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const clean = rawLine.replace(/^[•\-*▪◦–—]+\s*/, "").trim();
    if (!clean) continue;

    if (startMatchers.some((re) => re.test(clean)) && clean.length <= 72) {
      active = true;
      continue;
    }
    if (active && stopMatchers.some((re) => re.test(clean)) && clean.length <= 72) {
      active = false;
      continue;
    }
    if (!active) continue;

    if (clean.length < 8) continue;
    const normalized = clean.slice(0, 260);
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(normalized);
    if (items.length >= maxItems) break;
  }
  return items;
}

function extractEducationRequirements(lines: string[], fullText: string): string[] {
  const degreeMatches = new Set<string>();
  const degreeRe =
    /\b(?:b\.?tech|b\.?e\.?|bachelor(?:'s)?|b\.?sc|bca|m\.?tech|m\.?e\.?|master(?:'s)?|m\.?sc|mca|ph\.?d|bs\/ms)\b[^.\n]{0,70}/gi;
  let match: RegExpExecArray | null;
  while ((match = degreeRe.exec(fullText)) !== null) {
    const value = match[0].replace(/\s+/g, " ").trim().slice(0, 140);
    if (value.length >= 4) degreeMatches.add(value);
    if (degreeMatches.size >= 4) break;
  }
  if (degreeMatches.size > 0) return Array.from(degreeMatches);

  return splitSectionBullets(
    lines,
    [/^education\b/i],
    [/^(?:responsibilities|requirements|skills|benefits|perks|about|how to apply)\b/i],
    4,
  );
}

function extractApplicationUrl(text: string, jobUrl: string): string {
  const labeled = matchField(
    text.split("\n"),
    /^(?:apply(?:\s+here|\s+link|\s+url|\s+at)?|application\s*(?:link|url))\s*[:\-]\s*(https?:\/\/\S+)/i,
  );
  if (labeled) return labeled.replace(/[.,;)]+$/, "");
  const urls = text.match(URL_REGEX) ?? [];
  const applyCandidate = urls.find((u) => /apply|greenhouse|lever|ashby|workday|forms\.gle|typeform/i.test(u));
  if (applyCandidate) return applyCandidate.replace(/[.,;)]+$/, "");
  return jobUrl || "";
}

function extractApplicationDeadline(lines: string[]): string {
  return matchField(
    lines,
    /^(?:application\s+deadline|apply\s+by|deadline|last\s+date(?:\s+to\s+apply)?|closing\s+date)\s*[:\-]\s*(.+)$/i,
  ).slice(0, 80);
}

function extractRecruiterContact(lines: string[], fullText: string): JobRecruiterContactDTO | null {
  const email = EMAIL_REGEX.exec(fullText)?.[0] ?? "";
  const linkedinUrl = LINKEDIN_REGEX.exec(fullText)?.[0]?.replace(/[.,;)]+$/, "") ?? "";
  const recruiterName = matchField(
    lines,
    /^(?:recruiter|hiring\s+manager|contact\s+person|point\s+of\s+contact|hr\s+contact)\s*[:\-]\s*([^@,|\n]{2,80})/i,
  );
  const phoneLine = lines.find((l) => /\b(?:phone|tel|call|mobile|whatsapp)\b/i.test(l));
  const rawPhone = phoneLine ? PHONE_REGEX.exec(phoneLine)?.[0]?.trim() ?? "" : "";
  const phone = rawPhone.replace(/[^\d]/g, "").length >= 10 ? rawPhone : "";

  if (!email && !linkedinUrl && !recruiterName && !phone) return null;
  return {
    name: recruiterName.slice(0, 120),
    email: email.slice(0, 200),
    phone: phone.slice(0, 40),
    linkedinUrl: linkedinUrl.slice(0, 500),
  };
}

function extractAdditionalNotes(lines: string[]): string[] {
  const notes: string[] = [];
  const stipendOrBonus = lines.find((l) => /\b(?:stipend|equity|esops?|relocation|visa sponsorship|bonus|notice period|joining)\b/i.test(l));
  if (stipendOrBonus) notes.push(stipendOrBonus.slice(0, 220));
  return notes;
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

export function extractJobDetailsFromText(
  rawText: string,
  jobUrl = "",
): JobExtractedDetailsDTO {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const expRange = detectExperienceRange(cleaned);

  const respStop = [
    /^(?:requirements?|qualifications?|must[\s-]?have|required\s+skills|preferred|nice\s+to\s+have|bonus|what\s+you\s+bring|education|benefits|perks|compensation|salary|how\s+to\s+apply|about\s+us)\b/i,
  ];
  const reqStop = [
    /^(?:preferred|nice\s+to\s+have|bonus\s+points?|good\s+to\s+have|benefits|perks|compensation|salary|how\s+to\s+apply|about\s+us|responsibilities)\b/i,
  ];
  const prefStop = [
    /^(?:benefits|perks|compensation|salary|how\s+to\s+apply|about\s+us|location|education)\b/i,
  ];

  const responsibilities = splitSectionBullets(
    lines,
    [/^(?:key\s+)?responsibilities|what\s+you(?:'ll|\s+will)\s+do|role\s+overview|duties\b/i],
    respStop,
    10,
  );
  const qualifications = splitSectionBullets(
    lines,
    [/^(?:required\s+)?qualifications?|requirements?|must[\s-]?have|what\s+we(?:'re|\s+are)\s+looking\s+for|what\s+you\s+bring\b/i],
    reqStop,
    10,
  );
  const preferredSectionLines = splitSectionBullets(
    lines,
    [/^(?:preferred(?:\s+skills|\s+qualifications)?|nice\s+to\s+have|good\s+to\s+have|bonus\s+skills?)\b/i],
    prefStop,
    8,
  );

  const preferredSkills = extractSkillsFromText(preferredSectionLines.join("\n"));
  const preferredSet = new Set(preferredSkills);
  const requiredSource = qualifications.length > 0 ? qualifications.join("\n") : cleaned;
  const requiredSkills = extractSkillsFromText(requiredSource).filter((s) => !preferredSet.has(s));

  return {
    workMode: detectWorkMode(cleaned),
    minExperienceYears: expRange.min,
    maxExperienceYears: expRange.max,
    requiredSkills,
    preferredSkills,
    responsibilities,
    qualifications,
    educationRequirements: extractEducationRequirements(lines, cleaned),
    applicationUrl: extractApplicationUrl(cleaned, jobUrl),
    applicationDeadline: extractApplicationDeadline(lines),
    recruiterContact: extractRecruiterContact(lines, cleaned),
    additionalNotes: extractAdditionalNotes(lines),
  };
}

/**
 * Deterministic extractor for pasted job description or OCR screenshot text.
 * Never fabricates missing fields — leaves unknown values blank/null/empty array.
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
  const details = extractJobDetailsFromText(cleaned, jobUrl);
  const expRange = { min: details.minExperienceYears, max: details.maxExperienceYears };

  if (!location && details.workMode) {
    location = details.workMode;
  }

  return {
    company: company.slice(0, 160),
    role: role.slice(0, 200),
    description: cleaned.slice(0, 20_000),
    location: location.slice(0, 200),
    employmentType: detectEmploymentType(cleaned),
    experienceLevel: detectExperienceLevel(cleaned, expRange),
    salaryRange: detectSalaryRange(cleaned).slice(0, 120),
    jobUrl,
    rawText: cleaned,
    sourceType,
    ...details,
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

        const workMode =
          record.jobLocationType === "TELECOMMUTE" ? "Remote" : "";

        const validThrough =
          typeof record.validThrough === "string" ? record.validThrough.slice(0, 10) : "";

        const salaryObj = record.baseSalary as { currency?: string; value?: { minValue?: number; maxValue?: number; unitText?: string } } | undefined;
        const salaryRange =
          salaryObj?.value?.minValue && salaryObj?.value?.maxValue
            ? `${salaryObj.currency ?? ""} ${salaryObj.value.minValue}-${salaryObj.value.maxValue} ${salaryObj.value.unitText ?? ""}`.trim()
            : "";

        return {
          role: typeof record.title === "string" ? record.title.trim() : "",
          company: typeof org?.name === "string" ? org.name.trim() : "",
          location: locationParts.join(", "),
          employmentType: employment,
          workMode,
          applicationDeadline: validThrough,
          salaryRange,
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

  const pageTitle =
    $("h1").first().text().trim() ||
    $("meta[property='og:title']").attr("content")?.trim() ||
    $("title").text().trim();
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
    [pageTitle, ogSiteName ? `Company: ${ogSiteName}` : "", jsonLd.description || readableText]
      .filter(Boolean)
      .join("\n"),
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
    ...textFallback,
    company: (jsonLd.company || fallbackCompany).slice(0, 160),
    role: (jsonLd.role || fallbackRole).slice(0, 200),
    description: (jsonLd.description || readableText).slice(0, 20_000),
    location: (jsonLd.location || textFallback.location).slice(0, 200),
    employmentType: (jsonLd.employmentType || textFallback.employmentType).slice(0, 100),
    workMode: jsonLd.workMode || textFallback.workMode,
    applicationDeadline: jsonLd.applicationDeadline || textFallback.applicationDeadline,
    salaryRange: (jsonLd.salaryRange || textFallback.salaryRange).slice(0, 120),
    jobUrl,
    rawText: readableText.slice(0, 20_000),
    sourceType: "URL",
  };
}
