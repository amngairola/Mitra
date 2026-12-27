"use client";

import type { PublicPortfolioDTO } from "@applyflow/shared";
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Briefcase,
  Check,
  Code2,
  Copy,
  EyeOff,
  FileText,
  Github,
  Globe,
  GraduationCap,
  Linkedin,
  Mail,
  MapPin,
  Moon,
  Play,
  Sparkles,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SharePortfolioMenu } from "@/components/portfolio/share-portfolio-menu";
import { Button } from "@/components/ui/button";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { getInitials } from "@/lib/format";
import {
  formatPortfolioDateRange,
  groupSkillsByCategory,
  resolveVideoEmbed,
} from "@/lib/portfolio-utils";
import { cn, getSafeExternalUrl } from "@/lib/utils";

interface PublicPortfolioViewProps {
  portfolio: PublicPortfolioDTO;
  shareUrl?: string;
  previewMode?: boolean;
  isPublished?: boolean;
  hiddenSections?: string[];
  onBackToEditor?: () => void;
}

function getLinkIcon(category: string) {
  switch (category) {
    case "GITHUB":
      return Github;
    case "LINKEDIN":
      return Linkedin;
    case "LEETCODE":
    case "CODEFORCES":
    case "GEEKSFORGEEKS":
      return Code2;
    case "RESUME":
      return FileText;
    default:
      return Globe;
  }
}

function splitParagraphLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function PublicPortfolioView({
  portfolio,
  shareUrl,
  previewMode = false,
  isPublished = true,
  hiddenSections = [],
  onBackToEditor,
}: PublicPortfolioViewProps) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [imgFailed, setImgFailed] = useState(false);
  const [resolvedShareUrl, setResolvedShareUrl] = useState(shareUrl ?? "");
  const { copiedKey, copy } = useCopyToClipboard();

  useEffect(() => {
    if (!shareUrl && typeof window !== "undefined") {
      setResolvedShareUrl(`${window.location.origin}/u/${portfolio.slug}`);
    } else if (shareUrl) {
      setResolvedShareUrl(shareUrl);
    }
  }, [shareUrl, portfolio.slug]);

  const isLight = theme === "light";

  const skillGroups = useMemo(
    () => groupSkillsByCategory(portfolio.skills),
    [portfolio.skills],
  );
  const featuredProjects = useMemo(
    () => portfolio.projects.filter((project) => project.featured),
    [portfolio.projects],
  );
  const standardProjects = useMemo(
    () => portfolio.projects.filter((project) => !project.featured),
    [portfolio.projects],
  );

  const safeProfileImage = !imgFailed ? getSafeExternalUrl(portfolio.profileImage) : null;
  const safeResumeUrl = getSafeExternalUrl(portfolio.resumeLink?.url);
  const displayName = portfolio.name?.trim() || null;
  const wordmark = displayName || portfolio.headline || "Portfolio";

  const navItems = [
    portfolio.about ? { href: "#about", label: "About" } : null,
    skillGroups.length > 0 ? { href: "#skills", label: "Skills" } : null,
    portfolio.experience.length > 0 ? { href: "#experience", label: "Experience" } : null,
    portfolio.projects.length > 0 ? { href: "#projects", label: "Projects" } : null,
    portfolio.education.length > 0 ? { href: "#education", label: "Education" } : null,
    portfolio.videos.length > 0 ? { href: "#videos", label: "Videos" } : null,
    portfolio.contactEmail ? { href: "#contact", label: "Contact" } : null,
  ].filter(Boolean) as Array<{ href: string; label: string }>;

  const hasAnyVisibleSection = Boolean(
    displayName ||
      portfolio.headline ||
      portfolio.about ||
      skillGroups.length > 0 ||
      portfolio.experience.length > 0 ||
      portfolio.projects.length > 0 ||
      portfolio.education.length > 0 ||
      portfolio.videos.length > 0 ||
      portfolio.links.length > 0 ||
      safeResumeUrl ||
      portfolio.contactEmail,
  );

  // Scoped palette classes so the portfolio cleanly supports dark & light modes independently.
  const surface = isLight
    ? "bg-[#fafafa] text-zinc-900 selection:bg-zinc-900 selection:text-white"
    : "bg-[#09090b] text-zinc-100 selection:bg-orange-500/30 selection:text-white";
  const borderCol = isLight ? "border-zinc-200/90" : "border-white/[0.08]";
  const cardBg = isLight
    ? "bg-white border-zinc-200/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    : "bg-white/[0.025] border-white/[0.08]";
  const subtleText = isLight ? "text-zinc-600" : "text-zinc-400";
  const mutedText = isLight ? "text-zinc-500" : "text-zinc-500";
  const pillClass = isLight
    ? "border-zinc-200 bg-zinc-100/80 text-zinc-700"
    : "border-white/[0.09] bg-white/[0.04] text-zinc-300";

  return (
    <div id="top" className={cn("min-h-screen transition-colors duration-200", surface)}>
      {/* Owner Preview Notice */}
      {previewMode && (
        <div
          className={cn(
            "border-b px-4 py-2.5 text-xs",
            isLight
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-amber-500/25 bg-amber-500/10 text-amber-200",
          )}
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium",
                  isPublished
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-amber-500/20 text-amber-300",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    isPublished ? "bg-emerald-400" : "bg-amber-400",
                  )}
                />
                {isPublished ? "Published" : "Unpublished draft"}
              </span>
              {hiddenSections.length > 0 && (
                <span className="inline-flex items-center gap-1 opacity-90">
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                  Hidden: {hiddenSections.slice(0, 4).join(", ")}
                  {hiddenSections.length > 4 ? ` +${hiddenSections.length - 4} more` : ""}
                </span>
              )}
            </div>
            {onBackToEditor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onBackToEditor}
                className="h-7 text-xs"
              >
                <ArrowLeft className="h-3 w-3" />
                Back to Editor
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                <Link href="/profile">
                  <ArrowLeft className="h-3 w-3" />
                  Back to Editor
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Minimal sticky navigation */}
      <header
        className={cn(
          "sticky top-0 z-30 border-b backdrop-blur-md",
          borderCol,
          isLight ? "bg-[#fafafa]/85" : "bg-[#09090b]/80",
        )}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <a
            href="#top"
            className="flex min-w-0 items-center gap-2.5 text-sm font-semibold tracking-tight"
          >
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold",
                isLight
                  ? "border-zinc-300 bg-white text-zinc-900"
                  : "border-white/15 bg-white/[0.06] text-white",
              )}
            >
              {getInitials(wordmark) || "P"}
            </span>
            <span className="truncate">{wordmark}</span>
          </a>

          <nav className="hidden items-center gap-5 md:flex" aria-label="Portfolio sections">
            {navItems.slice(0, 5).map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={cn(
                  "text-xs font-medium transition-colors",
                  subtleText,
                  isLight ? "hover:text-zinc-900" : "hover:text-white",
                )}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
              className={cn(
                "h-8 w-8 rounded-lg",
                isLight
                  ? "text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
                  : "text-zinc-400 hover:bg-white/[0.07] hover:text-white",
              )}
            >
              {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </Button>
            {isPublished && (
              <SharePortfolioMenu
                profileUrl={resolvedShareUrl}
                displayName={displayName}
                variant="outline"
                size="sm"
                className={cn(
                  "h-8 rounded-lg text-xs",
                  isLight
                    ? "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
                    : "border-white/12 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.09]",
                )}
              />
            )}
          </div>
        </div>
      </header>

      <main className="relative overflow-hidden">
        {/* Subtle ambient radial glow */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-[420px]",
            isLight
              ? "bg-[radial-gradient(ellipse_60%_50%_at_50%_-10%,rgba(249,115,22,0.08),transparent)]"
              : "bg-[radial-gradient(ellipse_65%_55%_at_50%_-12%,rgba(249,115,22,0.12),transparent)]",
          )}
        />

        <div className="relative mx-auto max-w-5xl px-5 sm:px-8">
          {!hasAnyVisibleSection ? (
            <section className="py-28 text-center">
              <p className={cn("text-sm", subtleText)}>
                No public portfolio sections have been enabled yet.
              </p>
            </section>
          ) : (
            <>
              {/* A. Hero */}
              <section className="pb-16 pt-16 sm:pb-24 sm:pt-24">
                <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
                  <div className="max-w-2xl space-y-6">
                    {(portfolio.availability || portfolio.location) && (
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {portfolio.availability && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium",
                              isLight
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
                            )}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                            {portfolio.availability}
                          </span>
                        )}
                        {portfolio.location && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1",
                              pillClass,
                            )}
                          >
                            <MapPin className="h-3 w-3 opacity-75" />
                            {portfolio.location}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="space-y-3">
                      {displayName && (
                        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
                          {displayName}
                        </h1>
                      )}
                      {portfolio.headline && (
                        <p
                          className={cn(
                            "text-lg font-medium tracking-tight sm:text-xl",
                            isLight ? "text-orange-600" : "text-orange-400",
                          )}
                        >
                          {portfolio.headline}
                        </p>
                      )}
                      {portfolio.about && (
                        <p
                          className={cn(
                            "max-w-xl text-base leading-relaxed sm:text-[17px]",
                            subtleText,
                          )}
                        >
                          {portfolio.about.split(/\r?\n/)[0]}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {portfolio.contactEmail && (
                        <Button
                          asChild
                          size="default"
                          className={cn(
                            "rounded-lg px-5 font-medium",
                            isLight
                              ? "bg-zinc-900 text-white hover:bg-zinc-800"
                              : "bg-white text-zinc-950 hover:bg-zinc-200",
                          )}
                        >
                          <a href="#contact">
                            <Mail className="h-4 w-4" />
                            Contact Me
                          </a>
                        </Button>
                      )}
                      {portfolio.projects.length > 0 && (
                        <Button
                          asChild
                          variant="outline"
                          size="default"
                          className={cn(
                            "rounded-lg px-5",
                            isLight
                              ? "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-100"
                              : "border-white/15 bg-white/[0.04] text-zinc-100 hover:bg-white/[0.08]",
                          )}
                        >
                          <a href="#projects">View Projects</a>
                        </Button>
                      )}
                      {safeResumeUrl && (
                        <Button
                          asChild
                          variant="ghost"
                          size="default"
                          className={cn(
                            "rounded-lg",
                            isLight
                              ? "text-zinc-700 hover:bg-zinc-200/70"
                              : "text-zinc-300 hover:bg-white/[0.06] hover:text-white",
                          )}
                        >
                          <a href={safeResumeUrl} target="_blank" rel="noopener noreferrer">
                            <FileText className="h-4 w-4" />
                            {portfolio.resumeLink?.label || "Resume"}
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      )}
                    </div>

                    {portfolio.links.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        {portfolio.links.map((link, idx) => {
                          const safeUrl = getSafeExternalUrl(link.url);
                          if (!safeUrl) return null;
                          const Icon = getLinkIcon(link.category);
                          return (
                            <a
                              key={`${link.label}-${idx}`}
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                                isLight
                                  ? "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 hover:text-zinc-900"
                                  : "border-white/[0.09] bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:text-white",
                              )}
                            >
                              <Icon className="h-3.5 w-3.5 opacity-80" />
                              {link.label}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Avatar / Profile Photo */}
                  {(safeProfileImage || displayName) && (
                    <div className="shrink-0">
                      {safeProfileImage ? (
                        <div
                          className={cn(
                            "relative h-28 w-28 overflow-hidden rounded-2xl border sm:h-36 sm:w-36",
                            borderCol,
                            isLight ? "bg-zinc-100" : "bg-zinc-900",
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={safeProfileImage}
                            alt={displayName || "Profile photo"}
                            referrerPolicy="no-referrer"
                            onError={() => setImgFailed(true)}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div
                          className={cn(
                            "flex h-24 w-24 items-center justify-center rounded-2xl border text-2xl font-semibold tracking-tight sm:h-32 sm:w-32 sm:text-3xl",
                            borderCol,
                            isLight
                              ? "bg-gradient-to-br from-zinc-100 to-zinc-200/70 text-zinc-800"
                              : "bg-gradient-to-br from-white/[0.07] to-white/[0.02] text-zinc-200",
                          )}
                        >
                          {getInitials(displayName || "P")}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* B. About */}
              {portfolio.about && (
                <section id="about" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="grid gap-6 md:grid-cols-[180px_1fr]">
                    <div>
                      <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                        About
                      </h2>
                    </div>
                    <div className="max-w-2xl space-y-4">
                      {splitParagraphLines(portfolio.about).map((paragraph, idx) => (
                        <p
                          key={idx}
                          className={cn(
                            "text-[15px] leading-7 sm:text-base",
                            isLight ? "text-zinc-700" : "text-zinc-300",
                          )}
                        >
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {/* C. Technical Skills */}
              {skillGroups.length > 0 && (
                <section id="skills" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                        Technical Skills
                      </h2>
                      <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                        Core stack &amp; tooling
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {skillGroups.map((group, idx) => (
                      <div key={group.category} className={cn("rounded-xl border p-5", cardBg)}>
                        <div className="mb-3.5 flex items-center justify-between">
                          <h3 className="text-sm font-medium">{group.category}</h3>
                          <span className={cn("font-mono text-[11px]", mutedText)}>
                            0{idx + 1}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {group.items.map((skill) => (
                            <span
                              key={skill}
                              className={cn(
                                "rounded-md border px-2.5 py-1 text-xs font-medium",
                                pillClass,
                              )}
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* D. Experience Timeline */}
              {portfolio.experience.length > 0 && (
                <section id="experience" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                      Experience
                    </h2>
                    <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Where I&apos;ve worked
                    </p>
                  </div>

                  <div className={cn("relative space-y-8 border-l pl-6 sm:pl-8", borderCol)}>
                    {portfolio.experience.map((exp, idx) => {
                      const range = formatPortfolioDateRange(exp.startDate, exp.endDate);
                      const lines = splitParagraphLines(exp.description);
                      return (
                        <article key={`${exp.company}-${idx}`} className="relative">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "absolute -left-[31px] top-1.5 flex h-3 w-3 items-center justify-center rounded-full border sm:-left-[39px]",
                              isLight
                                ? "border-orange-500 bg-[#fafafa]"
                                : "border-orange-400 bg-[#09090b]",
                            )}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                          </span>

                          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                            <div>
                              <h3 className="text-base font-semibold sm:text-lg">
                                {exp.designation}
                              </h3>
                              <p className={cn("flex items-center gap-1.5 text-sm", subtleText)}>
                                <Briefcase className="h-3.5 w-3.5 opacity-70" />
                                {exp.company}
                              </p>
                            </div>
                            {range && (
                              <span
                                className={cn(
                                  "shrink-0 font-mono text-xs tabular-nums",
                                  mutedText,
                                )}
                              >
                                {range}
                              </span>
                            )}
                          </div>

                          {lines.length > 0 && (
                            <ul className="mt-3 max-w-3xl space-y-1.5">
                              {lines.map((line, lIdx) => (
                                <li
                                  key={lIdx}
                                  className={cn(
                                    "text-sm leading-relaxed",
                                    isLight ? "text-zinc-700" : "text-zinc-300",
                                  )}
                                >
                                  {line.replace(/^[•\-*]\s*/, "")}
                                </li>
                              ))}
                            </ul>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* E. Featured & Standard Projects */}
              {portfolio.projects.length > 0 && (
                <section id="projects" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                      Projects
                    </h2>
                    <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Selected engineering work
                    </p>
                  </div>

                  {featuredProjects.length > 0 && (
                    <div className="mb-6 grid gap-5">
                      {featuredProjects.map((project, idx) => {
                        const safeGithub = getSafeExternalUrl(project.githubUrl);
                        const safeLive = getSafeExternalUrl(project.projectUrl);
                        const lines = splitParagraphLines(project.description);
                        return (
                          <article
                            key={`featured-${project.name}-${idx}`}
                            className={cn(
                              "group relative overflow-hidden rounded-2xl border p-6 transition-colors sm:p-8",
                              isLight
                                ? "border-zinc-300 bg-white hover:border-zinc-400"
                                : "border-white/[0.12] bg-gradient-to-br from-white/[0.045] to-white/[0.015] hover:border-white/25",
                            )}
                          >
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-orange-500/60 to-transparent"
                            />
                            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-start">
                              <div className="space-y-4">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                                      isLight
                                        ? "border-orange-200 bg-orange-50 text-orange-700"
                                        : "border-orange-500/30 bg-orange-500/12 text-orange-300",
                                    )}
                                  >
                                    <Sparkles className="h-3 w-3" />
                                    Featured
                                  </span>
                                  <span className={cn("font-mono text-xs", mutedText)}>
                                    0{idx + 1}
                                  </span>
                                </div>
                                <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">
                                  {project.name}
                                </h3>
                                <div className="space-y-2">
                                  {lines.map((line, lIdx) => (
                                    <p
                                      key={lIdx}
                                      className={cn(
                                        "text-sm leading-relaxed sm:text-[15px]",
                                        isLight ? "text-zinc-700" : "text-zinc-300",
                                      )}
                                    >
                                      {line.replace(/^[•\-*]\s*/, "")}
                                    </p>
                                  ))}
                                </div>
                              </div>

                              <div className="flex flex-col justify-between gap-5 lg:items-end">
                                {project.technologies.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 lg:justify-end">
                                    {project.technologies.map((tech) => (
                                      <span
                                        key={tech}
                                        className={cn(
                                          "rounded-md border px-2.5 py-1 font-mono text-[11px]",
                                          pillClass,
                                        )}
                                      >
                                        {tech}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {(safeLive || safeGithub) && (
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    {safeLive && (
                                      <a
                                        href={safeLive}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn(
                                          "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
                                          isLight
                                            ? "bg-zinc-900 text-white hover:bg-zinc-800"
                                            : "bg-white text-zinc-950 hover:bg-zinc-200",
                                        )}
                                      >
                                        Live Demo
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                      </a>
                                    )}
                                    {safeGithub && (
                                      <a
                                        href={safeGithub}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn(
                                          "inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors",
                                          isLight
                                            ? "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
                                            : "border-white/15 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.1]",
                                        )}
                                      >
                                        <Github className="h-3.5 w-3.5" />
                                        Source
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {standardProjects.length > 0 && (
                    <div className="grid gap-4 md:grid-cols-2">
                      {standardProjects.map((project, idx) => {
                        const safeGithub = getSafeExternalUrl(project.githubUrl);
                        const safeLive = getSafeExternalUrl(project.projectUrl);
                        return (
                          <article
                            key={`std-${project.name}-${idx}`}
                            className={cn(
                              "flex flex-col justify-between rounded-xl border p-5 transition-colors sm:p-6",
                              cardBg,
                              isLight ? "hover:border-zinc-400" : "hover:border-white/20",
                            )}
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-3">
                                <h3 className="text-base font-semibold tracking-tight sm:text-lg">
                                  {project.name}
                                </h3>
                                {(safeLive || safeGithub) && (
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {safeGithub && (
                                      <a
                                        href={safeGithub}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`${project.name} GitHub repository`}
                                        className={cn(
                                          "rounded-md border p-1.5 transition-colors",
                                          isLight
                                            ? "border-zinc-200 text-zinc-600 hover:text-zinc-900"
                                            : "border-white/10 text-zinc-400 hover:text-white",
                                        )}
                                      >
                                        <Github className="h-3.5 w-3.5" />
                                      </a>
                                    )}
                                    {safeLive && (
                                      <a
                                        href={safeLive}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`${project.name} live demo`}
                                        className={cn(
                                          "rounded-md border p-1.5 transition-colors",
                                          isLight
                                            ? "border-zinc-200 text-zinc-600 hover:text-zinc-900"
                                            : "border-white/10 text-zinc-400 hover:text-white",
                                        )}
                                      >
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                              <p className={cn("text-sm leading-relaxed", subtleText)}>
                                {project.description}
                              </p>
                            </div>

                            {project.technologies.length > 0 && (
                              <div className="mt-5 flex flex-wrap gap-1.5 pt-1">
                                {project.technologies.map((tech) => (
                                  <span
                                    key={tech}
                                    className={cn(
                                      "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                                      pillClass,
                                    )}
                                  >
                                    {tech}
                                  </span>
                                ))}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* F. Education */}
              {portfolio.education.length > 0 && (
                <section id="education" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                      Education
                    </h2>
                    <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Academic background
                    </p>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {portfolio.education.map((edu, idx) => {
                      const range = formatPortfolioDateRange(edu.startDate, edu.endDate, "Ongoing");
                      return (
                        <article
                          key={`${edu.institution}-${idx}`}
                          className={cn("rounded-xl border p-5 sm:p-6", cardBg)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 text-xs font-medium text-orange-500">
                                <GraduationCap className="h-3.5 w-3.5" />
                                {range || "Education"}
                              </div>
                              <h3 className="text-base font-semibold">
                                {edu.degree}
                                {edu.fieldOfStudy ? ` in ${edu.fieldOfStudy}` : ""}
                              </h3>
                              <p className={cn("text-sm", subtleText)}>{edu.institution}</p>
                            </div>
                          </div>
                          {edu.description && (
                            <p className={cn("mt-3 text-sm leading-relaxed", subtleText)}>
                              {edu.description}
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* G. Videos */}
              {portfolio.videos.length > 0 && (
                <section id="videos" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                      Videos
                    </h2>
                    <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Introductions &amp; walkthroughs
                    </p>
                  </div>

                  <div className="grid gap-5 md:grid-cols-2">
                    {portfolio.videos.map((video, idx) => {
                      const embed = resolveVideoEmbed(video.url);
                      if (!embed) return null;
                      return (
                        <article
                          key={`${video.title}-${idx}`}
                          className={cn("overflow-hidden rounded-xl border", cardBg)}
                        >
                          <div className="aspect-video w-full bg-black/40">
                            {embed.kind === "iframe" ? (
                              <iframe
                                src={embed.src}
                                title={video.title}
                                loading="lazy"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                                className="h-full w-full border-0"
                              />
                            ) : embed.kind === "video" ? (
                              <video
                                src={embed.src}
                                controls
                                preload="none"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <a
                                href={embed.externalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-zinc-300 transition-colors hover:bg-white/[0.04] hover:text-white"
                              >
                                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/10">
                                  <Play className="h-4 w-4 fill-current" />
                                </span>
                                <span>Watch on {embed.provider}</span>
                              </a>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-3 p-4">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{video.title}</p>
                              <p className={cn("text-xs", mutedText)}>
                                {video.type === "INTRO_VIDEO"
                                  ? "Introduction"
                                  : "Project Walkthrough"}
                              </p>
                            </div>
                            <a
                              href={embed.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cn(
                                "shrink-0 rounded-md p-1.5 transition-colors",
                                subtleText,
                                isLight ? "hover:text-zinc-900" : "hover:text-white",
                              )}
                              aria-label={`Open ${video.title}`}
                            >
                              <ArrowUpRight className="h-4 w-4" />
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* H. Professional Links */}
              {(portfolio.links.length > 0 || safeResumeUrl) && (
                <section id="links" className={cn("border-t py-14 sm:py-20", borderCol)}>
                  <div className="mb-10">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-500">
                      Links
                    </h2>
                    <p className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Around the web
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {safeResumeUrl && portfolio.resumeLink && (
                      <a
                        href={safeResumeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                          "group flex items-center justify-between gap-3 rounded-xl border p-4 transition-colors",
                          cardBg,
                          isLight ? "hover:border-zinc-400" : "hover:border-white/25",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                              isLight
                                ? "border-orange-200 bg-orange-50 text-orange-600"
                                : "border-orange-500/25 bg-orange-500/10 text-orange-300",
                            )}
                          >
                            <FileText className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {portfolio.resumeLink.label}
                            </p>
                            <p className={cn("truncate text-xs", mutedText)}>
                              {portfolio.resumeLink.description || "Resume"}
                            </p>
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
                      </a>
                    )}

                    {portfolio.links.map((link, idx) => {
                      const safeUrl = getSafeExternalUrl(link.url);
                      if (!safeUrl) return null;
                      const Icon = getLinkIcon(link.category);
                      return (
                        <a
                          key={`grid-${link.label}-${idx}`}
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(
                            "group flex items-center justify-between gap-3 rounded-xl border p-4 transition-colors",
                            cardBg,
                            isLight ? "hover:border-zinc-400" : "hover:border-white/25",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                                pillClass,
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{link.label}</p>
                              <p className={cn("truncate text-xs", mutedText)}>
                                {link.description || safeUrl.replace(/^https?:\/\//, "")}
                              </p>
                            </div>
                          </div>
                          <ArrowUpRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
                        </a>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* I. Contact */}
              {portfolio.contactEmail && (
                <section id="contact" className={cn("border-t py-16 sm:py-24", borderCol)}>
                  <div
                    className={cn(
                      "rounded-2xl border p-8 text-center sm:p-12",
                      isLight
                        ? "border-zinc-200 bg-white"
                        : "border-white/[0.09] bg-gradient-to-b from-white/[0.04] to-transparent",
                    )}
                  >
                    <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                      Interested in working together?
                    </h2>
                    <p className={cn("mx-auto mt-3 max-w-md text-sm leading-relaxed", subtleText)}>
                      Reach out directly via email to discuss roles, collaborations, or engineering
                      projects.
                    </p>
                    <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                      <Button
                        asChild
                        size="default"
                        className={cn(
                          "rounded-lg px-5",
                          isLight
                            ? "bg-zinc-900 text-white hover:bg-zinc-800"
                            : "bg-white text-zinc-950 hover:bg-zinc-200",
                        )}
                      >
                        <a href={`mailto:${portfolio.contactEmail}`}>
                          <Mail className="h-4 w-4" />
                          {portfolio.contactEmail}
                        </a>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="default"
                        onClick={() =>
                          void copy(
                            portfolio.contactEmail!,
                            "contact-email",
                            "Contact email copied",
                          )
                        }
                        className={cn(
                          "rounded-lg",
                          isLight
                            ? "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
                            : "border-white/15 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.1]",
                        )}
                      >
                        {copiedKey === "contact-email" ? (
                          <Check className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                        Copy Email
                      </Button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {/* J. Footer */}
      <footer className={cn("border-t py-8", borderCol)}>
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-5 text-xs sm:flex-row sm:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {displayName && <span className="font-medium">{displayName}</span>}
            {portfolio.links.slice(0, 4).map((link, idx) => {
              const safeUrl = getSafeExternalUrl(link.url);
              if (!safeUrl) return null;
              return (
                <a
                  key={`footer-${link.label}-${idx}`}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "transition-colors",
                    mutedText,
                    isLight ? "hover:text-zinc-900" : "hover:text-white",
                  )}
                >
                  {link.label}
                </a>
              );
            })}
          </div>

          <div className="flex items-center gap-4">
            <Link
              href="/"
              className={cn(
                "transition-colors",
                mutedText,
                isLight ? "hover:text-zinc-900" : "hover:text-white",
              )}
            >
              Built with Mitra
            </Link>
            <a
              href="#top"
              className={cn(
                "inline-flex items-center gap-1 transition-colors",
                mutedText,
                isLight ? "hover:text-zinc-900" : "hover:text-white",
              )}
            >
              Top
              <ArrowUp className="h-3 w-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
