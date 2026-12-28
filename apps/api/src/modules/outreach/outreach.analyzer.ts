import type {
  OutreachAnalysisDTO,
  OutreachPurpose,
  OutreachRelevanceItemDTO,
  OutreachSelectedLinkDTO,
} from "@applyflow/shared";
import { extractJobDetailsFromText } from "../../utils/jobExtractor.js";
import type { CareerContext } from "./outreach.types.js";

const REQUIREMENT_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "Node.js", regex: /\bnode(?:\.js|js)?\b/i },
  { label: "TypeScript", regex: /\btypescript\b/i },
  { label: "JavaScript", regex: /\bjavascript\b/i },
  { label: "React", regex: /\breact(?:\.js|js)?\b/i },
  { label: "Next.js", regex: /\bnext(?:\.js|js)\b/i },
  { label: "Express.js", regex: /\bexpress(?:\.js|js)?\b/i },
  { label: "PostgreSQL", regex: /\bpostgres(?:ql)?\b/i },
  { label: "Prisma", regex: /\bprisma\b/i },
  { label: "MongoDB", regex: /\bmongo(?:db)?\b/i },
  { label: "Redis", regex: /\bredis\b/i },
  { label: "REST APIs", regex: /\brest(?:ful)?\s+apis?\b/i },
  { label: "GraphQL", regex: /\bgraphql\b/i },
  { label: "WebSockets / Real-time", regex: /\b(?:socket\.io|websockets?|real[\s-]?time)\b/i },
  { label: "Authentication / OAuth", regex: /\b(?:oauth|jwt|authentication|auth)\b/i },
  {
    label: "AI / LLM Workflows",
    regex: /\b(?:llm|genai|ai|langchain|langgraph|gemini|openai|rag|agent|qwen)\b/i,
  },
  { label: "Python", regex: /\bpython\b/i },
  { label: "Docker / DevOps", regex: /\b(?:docker|kubernetes|ci\/cd|devops|aws|gcp)\b/i },
  {
    label: "DSA / Problem Solving",
    regex: /\b(?:dsa|data structures|algorithms?|competitive programming|problem[\s-]?solving|leetcode)\b/i,
  },
  { label: "Frontend / UI", regex: /\b(?:frontend|front-end|ui|tailwind|css|accessibility)\b/i },
  {
    label: "Backend / Systems",
    regex: /\b(?:backend|back-end|api design|database|scalable|distributed)\b/i,
  },
  { label: "Full-stack", regex: /\b(?:full[\s-]?stack|end[\s-]?to[\s-]?end)\b/i },
];

const QUANTIFIED_METRIC_PATTERN =
  /[^.!?\n]*\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|k\+?|m\+?|users?|requests?|req\/s|apis?|endpoints?|bugs?|tickets?|hours?|days?)\b[^.!?\n]*/gi;

export function extractJobRequirements(
  roleTitle: string | null,
  description: string | undefined,
  customInstruction?: string,
): string[] {
  const haystack = `${roleTitle ?? ""}\n${description ?? ""}\n${customInstruction ?? ""}`;
  if (!haystack.trim()) return [];
  const patternMatches = REQUIREMENT_PATTERNS.filter((item) => item.regex.test(haystack)).map(
    (item) => item.label,
  );
  const extractedSkills = description ? extractJobDetailsFromText(description).requiredSkills : [];
  const seen = new Set<string>();
  const combined: string[] = [];
  for (const label of [...patternMatches, ...extractedSkills]) {
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(label);
    }
    if (combined.length >= 12) break;
  }
  return combined;
}

function tokenizeKeywords(text: string): Set<string> {
  const stopWords = new Set([
    "the",
    "and",
    "for",
    "with",
    "using",
    "from",
    "that",
    "this",
    "role",
    "team",
    "work",
    "will",
    "have",
    "your",
    "our",
    "you",
    "are",
    "build",
  ]);
  return new Set(
    (text.toLowerCase().match(/[a-z0-9.+#-]{2,}/g) ?? []).filter((w) => !stopWords.has(w)),
  );
}

function scoreTextOverlap(text: string, targetKeywords: Set<string>): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of targetKeywords) {
    if (lower.includes(kw)) score += 1;
  }
  return score;
}

export function buildRelevanceMap(
  requirements: string[],
  career: CareerContext,
): OutreachRelevanceItemDTO[] {
  return requirements.map((requirement) => {
    const pattern = REQUIREMENT_PATTERNS.find((p) => p.label === requirement);
    const regex =
      pattern?.regex ?? new RegExp(requirement.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const matchingProject = career.projects.find((p) =>
      regex.test(`${p.name} ${p.description} ${p.technologies.join(" ")}`),
    );
    if (matchingProject) {
      return {
        requirement,
        evidence: `Project: ${matchingProject.name}`,
      };
    }

    const matchingExp = career.experience.find((e) =>
      regex.test(`${e.designation} ${e.company} ${e.description}`),
    );
    if (matchingExp) {
      return {
        requirement,
        evidence: `${matchingExp.designation} at ${matchingExp.company}`,
      };
    }

    const matchingSkill = career.skills.find((s) => regex.test(s.name));
    if (matchingSkill) {
      return {
        requirement,
        evidence: `Skill: ${matchingSkill.name}`,
      };
    }

    if (
      requirement === "DSA / Problem Solving" &&
      (career.links.leetcode || career.links.codeforces || career.links.geeksforgeeks)
    ) {
      return {
        requirement,
        evidence: "Verified coding profile link",
      };
    }

    return { requirement, evidence: null };
  });
}

export function extractQuantifiedAchievements(career: CareerContext, maxItems = 4): string[] {
  const results: string[] = [];
  const seen = new Set<string>();

  const sources = [
    ...career.experience.map((e) => ({ label: e.company, text: e.description })),
    ...career.projects.map((p) => ({ label: p.name, text: p.description })),
  ];

  for (const source of sources) {
    const matches = source.text.match(QUANTIFIED_METRIC_PATTERN) ?? [];
    for (const raw of matches) {
      const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 140);
      const key = cleaned.toLowerCase();
      if (cleaned.length < 12 || seen.has(key)) continue;
      seen.add(key);
      results.push(`${source.label}: ${cleaned}`);
      if (results.length >= maxItems) return results;
    }
  }
  return results;
}

export function analyzeJobToProfileMatch(params: {
  roleTitle: string | null;
  requirements: string[];
  relevanceMap: OutreachRelevanceItemDTO[];
  rankedProjects: CareerContext["projects"];
  career: CareerContext;
}): OutreachAnalysisDTO {
  const matchedSkills: string[] = [];
  const gaps: string[] = [];

  for (const item of params.relevanceMap) {
    if (item.evidence) {
      matchedSkills.push(item.requirement);
    } else {
      gaps.push(item.requirement);
    }
  }

  return {
    role: params.roleTitle,
    requiredSkills: params.requirements,
    matchedSkills,
    relevantProjects: params.rankedProjects.map((p) => p.name),
    relevantAchievements: extractQuantifiedAchievements(params.career, 4),
    gaps,
  };
}

export function rankProjectsForRole(
  career: CareerContext,
  roleTitle: string | null,
  description: string | undefined,
  purpose: OutreachPurpose,
  customInstruction?: string,
  maxProjects = 2,
): CareerContext["projects"] {
  const keywords = tokenizeKeywords(
    `${roleTitle ?? ""} ${description ?? ""} ${customInstruction ?? ""}`,
  );
  const roleLower = (roleTitle ?? "").toLowerCase();
  const isBackend = /\b(backend|back-end|api|server|platform|systems)\b/i.test(roleLower);
  const isFrontend = /\b(frontend|front-end|ui|ux|react)\b/i.test(roleLower);
  const isAi = /\b(ai|ml|llm|genai|agent|machine learning)\b/i.test(
    `${roleLower} ${description ?? ""}`,
  );
  const isStartup = purpose === "startup_cold_email" || purpose === "founder_outreach";

  const scored = career.projects.map((proj) => {
    const text = `${proj.name} ${proj.description} ${proj.technologies.join(" ")}`;
    let score = scoreTextOverlap(text, keywords) * 3;
    if (
      isBackend &&
      /\b(node|express|postgres|redis|api|auth|jwt|oauth|mongodb|database)\b/i.test(text)
    ) {
      score += 4;
    }
    if (isFrontend && /\b(react|next|tailwind|ui|component|typescript|css)\b/i.test(text)) {
      score += 4;
    }
    if (isAi && /\b(ai|genai|llm|langchain|langgraph|gemini|rag|agent)\b/i.test(text)) {
      score += 5;
    }
    if (isStartup && proj.projectUrl) score += 3;
    if (proj.githubUrl) score += 1;
    return { proj, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxProjects)
    .map((entry) => entry.proj);
}

export function selectRelevantLinks(
  career: CareerContext,
  roleTitle: string | null,
  requirements: string[],
  rankedProjects: CareerContext["projects"],
  purpose: OutreachPurpose,
): OutreachSelectedLinkDTO[] {
  const selected: OutreachSelectedLinkDTO[] = [];
  const seenUrls = new Set<string>();
  const push = (
    label: string,
    url: string | null | undefined,
    category: string,
    reason: string,
  ) => {
    if (!url || seenUrls.has(url)) return;
    seenUrls.add(url);
    selected.push({ label, url, category, reason });
  };

  const roleLower = (roleTitle ?? "").toLowerCase();
  const isStartupOrFounder = purpose === "startup_cold_email" || purpose === "founder_outreach";
  const isBackend = /\b(backend|back-end|api|platform|systems|sde)\b/i.test(roleLower);
  const isAi =
    /\b(ai|llm|genai|ml)\b/i.test(roleLower) || requirements.includes("AI / LLM Workflows");
  const isDsaFocused = requirements.includes("DSA / Problem Solving");

  // Always include main Resume URL when available
  push("Resume & Work", career.links.resume, "RESUME", "Primary resume reference");

  if (isStartupOrFounder) {
    push("Portfolio", career.links.portfolio ?? career.links.website, "PORTFOLIO", "Shows shipped work");
    push("GitHub", career.links.github, "GITHUB", "Code quality and ownership");
    if (rankedProjects[0]?.projectUrl) {
      push(
        `${rankedProjects[0].name} (Live)`,
        rankedProjects[0].projectUrl,
        "PROJECT_LIVE",
        "Most relevant deployed project",
      );
    }
  } else if (isAi) {
    push("GitHub", career.links.github, "GITHUB", "AI implementation code");
    push(
      "Project Walkthrough",
      career.links.walkthroughVideo,
      "WALKTHROUGH_VIDEO",
      "Walkthrough of relevant AI project",
    );
    if (rankedProjects[0]?.projectUrl) {
      push(
        `${rankedProjects[0].name} (Live)`,
        rankedProjects[0].projectUrl,
        "PROJECT_LIVE",
        "Relevant live project",
      );
    }
  } else if (isBackend) {
    push("GitHub", career.links.github, "GITHUB", "Backend repositories and code");
    if (rankedProjects[0]?.githubUrl) {
      push(
        `${rankedProjects[0].name} (Code)`,
        rankedProjects[0].githubUrl,
        "PROJECT_GITHUB",
        "Relevant backend project",
      );
    }
    push("Project Walkthrough", career.links.walkthroughVideo, "WALKTHROUGH_VIDEO", "Technical walkthrough");
  } else {
    push(
      "Portfolio",
      career.links.portfolio ?? career.links.website,
      "PORTFOLIO",
      "Overview of projects and background",
    );
    push("GitHub", career.links.github, "GITHUB", "Code samples");
  }

  if (isDsaFocused) {
    push("LeetCode", career.links.leetcode, "LEETCODE", "Verified problem-solving profile");
    push("Codeforces", career.links.codeforces, "CODEFORCES", "Competitive programming profile");
    push("GeeksforGeeks", career.links.geeksforgeeks, "GEEKSFORGEEKS", "DSA practice profile");
  }

  if (
    selected.length < 4 &&
    (purpose === "recruiter_outreach" ||
      purpose === "founder_outreach" ||
      purpose === "job_application")
  ) {
    push("LinkedIn", career.links.linkedin, "LINKEDIN", "Professional profile");
  }

  return selected.slice(0, 4);
}
