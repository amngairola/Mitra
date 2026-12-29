import fs from "node:fs";
import path from "node:path";
import {
  canUsePortfolioTemplate,
  PORTFOLIO_ACCENT_COLORS,
  PORTFOLIO_FONTS,
  PORTFOLIO_TEMPLATES,
  PORTFOLIO_THEMES,
  type PublicPortfolioDTO,
} from "@applyflow/shared";
import { describe, expect, it } from "vitest";
import {
  buildPortfolioMetadataModel,
  groupSkillsByCategory,
  resolveVideoEmbed,
} from "../src/lib/portfolio-utils";

const SAMPLE_PORTFOLIO: PublicPortfolioDTO = {
  slug: "dev-builder",
  allowIndexing: true,
  templateId: "bento",
  theme: "navy",
  accentColor: "emerald",
  fontFamily: "sans",
  name: "Dev Builder",
  headline: "Full-Stack Software Engineer",
  about: "Building scalable web platforms and AI-assisted developer tools.",
  profileImage: "https://example.com/avatar.png",
  location: "Remote",
  availability: "Open to work",
  contactEmail: "hello@dev.example",
  contactPhone: null,
  skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "LangGraph", "Docker"],
  experience: [],
  education: [],
  projects: [
    {
      name: "Project Alpha",
      description: "Real-time collaboration suite.",
      technologies: ["React", "Node.js"],
      githubUrl: "https://github.com/example/alpha",
      projectUrl: "https://alpha.example.com",
      featured: true,
    },
  ],
  links: [],
  resumeLink: null,
  videos: [],
  certifications: [],
  achievements: [],
};

describe("Public Portfolio Builder (Frontend Helpers & Templates)", () => {
  it("exposes all 8 templates, 4 themes, 6 accent colors, and 3 fonts with tier gating", () => {
    expect(PORTFOLIO_TEMPLATES).toHaveLength(8);
    expect(PORTFOLIO_THEMES).toHaveLength(4);
    expect(PORTFOLIO_ACCENT_COLORS).toHaveLength(6);
    expect(PORTFOLIO_FONTS).toHaveLength(3);

    expect(canUsePortfolioTemplate("FREE", "basic")).toBe(true);
    expect(canUsePortfolioTemplate("FREE", "profile-card")).toBe(true);
    expect(canUsePortfolioTemplate("FREE", "product-cards")).toBe(false);
    expect(canUsePortfolioTemplate("FREE", "bento")).toBe(false);
    expect(canUsePortfolioTemplate("PRO", "editorial")).toBe(true);
    expect(canUsePortfolioTemplate("PRO", "boutique")).toBe(false);
    expect(canUsePortfolioTemplate("BUSINESS", "boutique")).toBe(true);
  });

  it("groups skills cleanly, deduplicates duplicates, and classifies video embeds safely", () => {
    const groups = groupSkillsByCategory([
      "TypeScript",
      "typescript",
      "React",
      "PostgreSQL",
      "LangGraph",
      "Docker",
      "Node.js",
    ]);
    expect(groups.some((g) => g.category === "Languages" && g.items.includes("TypeScript"))).toBe(true);
    expect(groups.some((g) => g.category === "AI & GenAI" && g.items.includes("LangGraph"))).toBe(true);
    expect(groups.flatMap((g) => g.items).filter((s) => s.toLowerCase() === "typescript")).toHaveLength(1);

    expect(resolveVideoEmbed("https://youtu.be/dQw4w9WgXcQ")?.kind).toBe("iframe");
    expect(resolveVideoEmbed("https://www.loom.com/share/1234567890abcdef12345678")?.kind).toBe("iframe");
    expect(resolveVideoEmbed("javascript:alert(1)")).toBeNull();
  });

  it("builds dynamic SEO metadata respecting allowIndexing and canonical origin", () => {
    const meta = buildPortfolioMetadataModel(SAMPLE_PORTFOLIO, "https://mitraa.app");
    expect(meta.title).toBe("Dev Builder — Full-Stack Software Engineer");
    expect(meta.canonicalUrl).toBe("https://mitraa.app/u/dev-builder");
    expect(meta.robots).toEqual({ index: true, follow: true });

    const noIndex = buildPortfolioMetadataModel(
      { ...SAMPLE_PORTFOLIO, allowIndexing: false },
      null,
    );
    expect(noIndex.robots).toEqual({ index: false, follow: false });
    expect(noIndex.canonicalUrl).toBeUndefined();
  });

  it("keeps all 8 template components free of hardcoded user names or private env secrets", () => {
    const templatesFile = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/portfolio/portfolio-templates.tsx"),
      "utf8",
    );
    expect(templatesFile).toContain("BasicTemplate");
    expect(templatesFile).toContain("ProfileCardTemplate");
    expect(templatesFile).toContain("ProductCardsTemplate");
    expect(templatesFile).toContain("LeaderboardTemplate");
    expect(templatesFile).toContain("CarouselTemplate");
    expect(templatesFile).toContain("EditorialTemplate");
    expect(templatesFile).toContain("BentoTemplate");
    expect(templatesFile).toContain("BoutiqueTemplate");
    expect(templatesFile).not.toContain("Gaming/creator vibe");
    expect(templatesFile).not.toContain("HF_TOKEN");
    expect(templatesFile).not.toContain("Aman Gairola");
  });

  it("does not nest block-level p or ul elements inside AlertDescription in PublicPortfolioCard", () => {
    const portfolioCard = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/profile/public-portfolio-card.tsx"),
      "utf8",
    );
    expect(portfolioCard).not.toMatch(/<AlertDescription[^>]*>[\s\S]*?<(p|ul|div)\b/i);
    expect(portfolioCard).toContain('<div className="text-xs space-y-1">');
  });
});
