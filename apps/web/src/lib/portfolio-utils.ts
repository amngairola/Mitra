import type { PublicPortfolioDTO } from "@applyflow/shared";
import { getSafeExternalUrl } from "./utils";

export const SKILL_GROUP_ORDER = [
  "Languages",
  "Frontend",
  "Backend",
  "Databases",
  "AI & GenAI",
  "Tools & DevOps",
  "Other",
] as const;

export type SkillGroupName = (typeof SKILL_GROUP_ORDER)[number];

const SKILL_RULES: Array<{ group: SkillGroupName; terms: string[] }> = [
  {
    group: "AI & GenAI",
    terms: [
      "langchain",
      "langgraph",
      "openai",
      "gemini",
      "llm",
      "llms",
      "genai",
      "gen ai",
      "generative ai",
      "rag",
      "ai",
      "machine learning",
      "deep learning",
      "pytorch",
      "tensorflow",
      "hugging face",
      "huggingface",
      "nlp",
      "prompt engineering",
      "embeddings",
      "tesseract",
      "ocr",
      "groq",
    ],
  },
  {
    group: "Databases",
    terms: [
      "postgresql",
      "postgres",
      "mysql",
      "mongodb",
      "mongo",
      "redis",
      "sqlite",
      "prisma",
      "drizzle",
      "mongoose",
      "supabase",
      "dynamodb",
      "firebase",
      "firestore",
      "elasticsearch",
      "neo4j",
      "cassandra",
      "neon",
    ],
  },
  {
    group: "Languages",
    terms: [
      "typescript",
      "javascript",
      "python",
      "java",
      "c++",
      "cpp",
      "c#",
      "csharp",
      "golang",
      "go",
      "rust",
      "sql",
      "c",
      "ruby",
      "php",
      "kotlin",
      "swift",
      "scala",
      "dart",
      "bash",
      "shell",
      "html",
      "html5",
    ],
  },
  {
    group: "Frontend",
    terms: [
      "react",
      "react.js",
      "reactjs",
      "next.js",
      "nextjs",
      "vue",
      "vue.js",
      "angular",
      "svelte",
      "tailwind",
      "tailwindcss",
      "tailwind css",
      "css",
      "css3",
      "sass",
      "scss",
      "shadcn",
      "shadcn/ui",
      "radix",
      "redux",
      "zustand",
      "tanstack",
      "react query",
      "react hook form",
      "vite",
      "webpack",
      "bootstrap",
      "framer motion",
      "recharts",
      "material ui",
      "mui",
    ],
  },
  {
    group: "Backend",
    terms: [
      "node.js",
      "nodejs",
      "node",
      "express",
      "express.js",
      "expressjs",
      "nestjs",
      "fastapi",
      "django",
      "flask",
      "spring",
      "spring boot",
      "rest",
      "rest api",
      "rest apis",
      "graphql",
      "socket.io",
      "socketio",
      "websocket",
      "websockets",
      "grpc",
      "trpc",
      "jwt",
      "oauth",
      "oauth 2.0",
      "nextauth",
      "zod",
      "mern",
      "mern stack",
      "microservices",
      "bullmq",
      "passport",
      "webhook",
    ],
  },
  {
    group: "Tools & DevOps",
    terms: [
      "git",
      "github",
      "gitlab",
      "docker",
      "kubernetes",
      "aws",
      "gcp",
      "azure",
      "vercel",
      "render",
      "netlify",
      "ci/cd",
      "github actions",
      "linux",
      "nginx",
      "vitest",
      "jest",
      "supertest",
      "playwright",
      "cypress",
      "postman",
      "figma",
      "cloudinary",
      "terraform",
      "sentry",
      "datadog",
      "prometheus",
      "turbopack",
      "npm",
      "pnpm",
      "yarn",
      "jira",
      "gmail api",
    ],
  },
];

function classifySkill(rawSkill: string): SkillGroupName {
  const normalized = rawSkill.trim().toLowerCase();
  if (!normalized) return "Other";

  for (const rule of SKILL_RULES) {
    for (const term of rule.terms) {
      if (normalized === term) return rule.group;
    }
  }

  for (const rule of SKILL_RULES) {
    for (const term of rule.terms) {
      if (term.length >= 4 && normalized.includes(term)) return rule.group;
    }
  }

  return "Other";
}

export function groupSkillsByCategory(
  skills: string[],
): Array<{ category: SkillGroupName; items: string[] }> {
  const buckets = new Map<SkillGroupName, string[]>();
  const seen = new Set<string>();

  for (const raw of skills) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const dedupeKey = trimmed.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const group = classifySkill(trimmed);
    const list = buckets.get(group) ?? [];
    list.push(trimmed);
    buckets.set(group, list);
  }

  return SKILL_GROUP_ORDER.filter((group) => (buckets.get(group)?.length ?? 0) > 0).map(
    (category) => ({
      category,
      items: buckets.get(category)!,
    }),
  );
}

export type ResolvedVideoEmbed =
  | { kind: "iframe"; src: string; provider: string; externalUrl: string }
  | { kind: "video"; src: string; provider: string; externalUrl: string }
  | { kind: "link"; src: string; provider: string; externalUrl: string };

export function resolveVideoEmbed(rawUrl: string): ResolvedVideoEmbed | null {
  const safe = getSafeExternalUrl(rawUrl);
  if (!safe) return null;

  let parsed: URL;
  try {
    parsed = new URL(safe);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const pathname = parsed.pathname;

  // YouTube
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = pathname.replace(/^\//, "").split("/")[0] || null;
    } else if (pathname.startsWith("/watch")) {
      videoId = parsed.searchParams.get("v");
    } else if (pathname.startsWith("/embed/")) {
      videoId = pathname.slice("/embed/".length).split("/")[0] || null;
    } else if (pathname.startsWith("/shorts/")) {
      videoId = pathname.slice("/shorts/".length).split("/")[0] || null;
    }
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        kind: "iframe",
        src: `https://www.youtube-nocookie.com/embed/${videoId}`,
        provider: "YouTube",
        externalUrl: safe,
      };
    }
  }

  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const match = pathname.match(/(?:\/video)?\/(\d{6,15})(?:\/|$)/);
    if (match?.[1]) {
      return {
        kind: "iframe",
        src: `https://player.vimeo.com/video/${match[1]}`,
        provider: "Vimeo",
        externalUrl: safe,
      };
    }
  }

  // Loom
  if (host === "loom.com") {
    const match = pathname.match(/^\/(?:share|embed)\/([a-zA-Z0-9]{16,48})/);
    if (match?.[1]) {
      return {
        kind: "iframe",
        src: `https://www.loom.com/embed/${match[1]}`,
        provider: "Loom",
        externalUrl: safe,
      };
    }
  }

  // Direct HTML5 / Cloudinary video URL
  if (
    /\.(mp4|webm|mov|ogg)$/i.test(pathname) ||
    (host === "res.cloudinary.com" && pathname.includes("/video/upload/"))
  ) {
    return {
      kind: "video",
      src: safe,
      provider: host === "res.cloudinary.com" ? "Cloudinary Video" : "Video",
      externalUrl: safe,
    };
  }

  return {
    kind: "link",
    src: safe,
    provider: host,
    externalUrl: safe,
  };
}

export function formatPortfolioDateRange(
  startIso: string | null,
  endIso: string | null,
  ongoingLabel = "Present",
): string | null {
  const formatMonthYear = (iso: string): string | null => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  };

  const start = startIso ? formatMonthYear(startIso) : null;
  const end = endIso ? formatMonthYear(endIso) : null;

  if (start && end) return `${start} — ${end}`;
  if (start && !end) return `${start} — ${ongoingLabel}`;
  if (!start && end) return end;
  return null;
}

export function buildPortfolioShareUrls(profileUrl: string, displayName?: string | null) {
  const label = displayName?.trim() ? `${displayName.trim()}'s portfolio` : "this portfolio";
  return {
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(profileUrl)}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`Check out ${label}: ${profileUrl}`)}`,
  };
}

export function resolveCanonicalOrigin(): string | null {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.AUTH_URL?.trim() || "";
  if (!configured) return null;
  const safe = getSafeExternalUrl(configured);
  if (!safe) return null;
  return safe.replace(/\/+$/, "");
}

export function buildPortfolioMetadataModel(
  portfolio: PublicPortfolioDTO,
  canonicalOrigin: string | null,
) {
  const title =
    portfolio.name && portfolio.headline
      ? `${portfolio.name} — ${portfolio.headline}`
      : portfolio.name
        ? `${portfolio.name} | Developer Portfolio`
        : portfolio.headline
          ? `${portfolio.headline} | Developer Portfolio`
          : "Developer Portfolio";

  const rawDescription =
    portfolio.about?.replace(/\s+/g, " ").trim() ||
    (portfolio.headline
      ? `${portfolio.name ? `${portfolio.name} — ` : ""}${portfolio.headline}`
      : portfolio.skills.length > 0
        ? `Explore projects and skills${portfolio.name ? ` by ${portfolio.name}` : ""}: ${portfolio.skills.slice(0, 6).join(", ")}.`
        : "Public developer portfolio built with Mitraa.");

  const description =
    rawDescription.length > 160 ? `${rawDescription.slice(0, 157).trimEnd()}...` : rawDescription;

  const canonicalUrl = canonicalOrigin
    ? `${canonicalOrigin.replace(/\/+$/, "")}/u/${encodeURIComponent(portfolio.slug)}`
    : undefined;

  const safeImage = getSafeExternalUrl(portfolio.profileImage);

  return {
    title,
    description,
    canonicalUrl,
    imageUrl: safeImage ?? undefined,
    robots: portfolio.allowIndexing
      ? { index: true, follow: true }
      : { index: false, follow: false },
  };
}
