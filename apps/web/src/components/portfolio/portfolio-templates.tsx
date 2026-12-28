"use client";

import type {
  PortfolioTemplateId,
  PublicPortfolioDTO,
} from "@applyflow/shared";
import {
  ArrowUpRight,
  Award,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Github,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  Play,
  Sparkles,
  Trophy,
} from "lucide-react";
import { useState } from "react";
import {
  getAllPublicLinks,
  getCategoryIcon,
  splitParagraphLines,
  type ResolvedPortfolioStyle,
} from "@/components/portfolio/portfolio-theme";
import { Button } from "@/components/ui/button";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { getInitials } from "@/lib/format";
import {
  formatPortfolioDateRange,
  groupSkillsByCategory,
  resolveVideoEmbed,
} from "@/lib/portfolio-utils";
import { cn, getSafeExternalUrl } from "@/lib/utils";

export interface FullTemplateProps {
  portfolio: PublicPortfolioDTO;
  style: ResolvedPortfolioStyle;
  safeProfileImage: string | null;
  safeResumeUrl: string | null;
  onImageError: () => void;
  showSection: (key: string) => boolean;
}

function Avatar({
  src,
  name,
  onError,
  className,
  fallbackClassName,
}: {
  src: string | null;
  name: string | null;
  onError: () => void;
  className?: string;
  fallbackClassName?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || "Profile picture"}
        referrerPolicy="no-referrer"
        onError={onError}
        className={cn("object-cover", className)}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex items-center justify-center font-semibold tracking-tight",
        className,
        fallbackClassName,
      )}
    >
      {getInitials(name || "M")}
    </div>
  );
}

function SharedVideosSection({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  if (portfolio.videos.length === 0) return null;
  const { surface, accentText } = style;
  return (
    <section id="videos" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Videos
      </h2>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {portfolio.videos.map((video, idx) => {
          const embed = resolveVideoEmbed(video.url);
          if (!embed) return null;
          return (
            <article key={`${video.title}-${idx}`} className={cn("overflow-hidden rounded-2xl border", surface.card)}>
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
                  <video src={embed.src} controls preload="none" className="h-full w-full object-cover" />
                ) : (
                  <a
                    href={embed.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-slate-200 hover:bg-white/5"
                  >
                    <Play className="h-6 w-6" />
                    Watch on {embed.provider}
                  </a>
                )}
              </div>
              <p className={cn("p-4 text-sm font-medium", surface.ink)}>{video.title}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function SharedCertsSection({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  if (portfolio.certifications.length === 0) return null;
  const { surface, accentText } = style;
  return (
    <section id="certifications" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Certifications
      </h2>
      <div className="mt-6 grid gap-3.5 sm:grid-cols-2">
        {portfolio.certifications.map((cert, idx) => {
          const safeUrl = getSafeExternalUrl(cert.url);
          return (
            <article key={`${cert.title}-${idx}`} className={cn("flex items-start justify-between gap-3 rounded-2xl border p-5", surface.card)}>
              <div className="min-w-0 space-y-1">
                <p className={cn("flex items-center gap-1.5 text-sm font-semibold", surface.ink)}>
                  <Award className={cn("h-4 w-4 shrink-0", accentText)} />
                  <span className="truncate">{cert.title}</span>
                </p>
                {(cert.issuer || cert.date) && (
                  <p className={cn("text-xs", surface.muted)}>
                    {[cert.issuer, cert.date].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`View ${cert.title}`}
                  className={cn("shrink-0 rounded-md border p-1.5 transition-colors", surface.pill, surface.cardHover)}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function SharedAchievementsSection({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  if (portfolio.achievements.length === 0) return null;
  const { surface, accentText, accent } = style;
  return (
    <section id="achievements" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Achievements &amp; Milestones
      </h2>
      <div className="mt-6 grid gap-3.5 sm:grid-cols-2">
        {portfolio.achievements.map((item, idx) => (
          <article key={`${item.title}-${idx}`} className={cn("rounded-2xl border p-5 space-y-1.5", surface.card)}>
            <div className="flex items-start justify-between gap-3">
              <p className={cn("flex items-center gap-2 text-sm font-semibold", surface.ink)}>
                <Trophy className={cn("h-4 w-4 shrink-0", accentText)} />
                {item.title}
              </p>
              {item.metric && (
                <span className={cn("shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums", accent.bgSoft, accent.borderSoft, accentText)}>
                  {item.metric}
                </span>
              )}
            </div>
            {item.description && <p className={cn("text-xs leading-relaxed", surface.subtle)}>{item.description}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}

function SharedContactSection({
  portfolio,
  style,
  heading = "Interested in working together?",
}: Pick<FullTemplateProps, "portfolio" | "style"> & { heading?: string }) {
  const { copiedKey, copy } = useCopyToClipboard();
  if (!portfolio.contactEmail && !portfolio.contactPhone) return null;
  const { surface, accent } = style;
  return (
    <section id="contact" className={cn("border-t py-14", surface.border)}>
      <div className={cn("rounded-3xl border p-8 text-center sm:p-12", surface.card)}>
        <h2 className={cn("text-2xl font-semibold tracking-tight sm:text-3xl", surface.ink)}>
          {heading}
        </h2>
        <p className={cn("mx-auto mt-2.5 max-w-md text-sm", surface.subtle)}>
          Reach out directly to discuss roles, collaborations, or engineering work.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {portfolio.contactEmail && (
            <>
              <a
                href={`mailto:${portfolio.contactEmail}`}
                className={cn("inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors", accent.solidBtn)}
              >
                <Mail className="h-4 w-4" />
                {portfolio.contactEmail}
              </a>
              <Button
                type="button"
                variant="outline"
                onClick={() => void copy(portfolio.contactEmail!, "contact-email", "Contact email copied")}
                className={cn("rounded-full", surface.pill)}
              >
                {copiedKey === "contact-email" ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                Copy Email
              </Button>
            </>
          )}
          {portfolio.contactPhone && (
            <a
              href={`tel:${portfolio.contactPhone.replace(/[^\d+]/g, "")}`}
              className={cn("inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition-colors", surface.secondaryBtn)}
            >
              <Phone className="h-4 w-4" />
              {portfolio.contactPhone}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

function SharedSkillsGrid({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  const skillGroups = groupSkillsByCategory(portfolio.skills);
  if (skillGroups.length === 0) return null;
  const { surface, accentText } = style;
  return (
    <section id="skills" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Technical Skills
      </h2>
      <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight", surface.ink)}>
        Core stack &amp; tooling
      </p>
      <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {skillGroups.map((group, idx) => (
          <div key={group.category} className={cn("rounded-2xl border p-5", surface.card)}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className={cn("text-sm font-semibold", surface.ink)}>{group.category}</h3>
              <span className={cn("font-mono text-[11px] tabular-nums", surface.muted)}>
                {String(idx + 1).padStart(2, "0")}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.items.map((skill) => (
                <span key={skill} className={cn("rounded-md border px-2.5 py-1 text-xs font-medium", surface.pill)}>
                  {skill}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SharedExperienceTimeline({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  if (portfolio.experience.length === 0) return null;
  const { surface, accentText, accent } = style;
  return (
    <section id="experience" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Experience
      </h2>
      <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight", surface.ink)}>
        Where I&apos;ve worked
      </p>
      <div className={cn("relative mt-8 space-y-7 border-l pl-6 sm:pl-8", surface.border)}>
        {portfolio.experience.map((exp, idx) => {
          const range = formatPortfolioDateRange(exp.startDate, exp.endDate);
          return (
            <article key={`${exp.company}-${idx}`} className="relative">
              <span
                aria-hidden="true"
                className={cn(
                  "absolute -left-[31px] top-1.5 flex h-3 w-3 items-center justify-center rounded-full border sm:-left-[39px]",
                  accent.borderSoft,
                  surface.timelineDotBg,
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", accent.bar)} />
              </span>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <div>
                  <h3 className={cn("text-base font-semibold", surface.ink)}>{exp.designation}</h3>
                  <p className={cn("flex items-center gap-1.5 text-sm", surface.subtle)}>
                    <Briefcase className="h-3.5 w-3.5 opacity-70" />
                    {exp.company}
                  </p>
                </div>
                {range && <span className={cn("font-mono text-xs tabular-nums", surface.muted)}>{range}</span>}
              </div>
              <ul className="mt-2.5 max-w-3xl space-y-1.5">
                {splitParagraphLines(exp.description).map((line, lIdx) => (
                  <li key={lIdx} className={cn("text-sm leading-relaxed", surface.subtle)}>
                    {line.replace(/^[•\-*]\s*/, "")}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function SharedEducationGrid({ portfolio, style }: Pick<FullTemplateProps, "portfolio" | "style">) {
  if (portfolio.education.length === 0) return null;
  const { surface, accentText } = style;
  return (
    <section id="education" className={cn("border-t py-12 sm:py-16", surface.border)}>
      <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>
        Education
      </h2>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {portfolio.education.map((edu, idx) => (
          <article key={`${edu.institution}-${idx}`} className={cn("rounded-2xl border p-5", surface.card)}>
            <div className={cn("flex items-center gap-2 text-xs font-medium", accentText)}>
              <GraduationCap className="h-3.5 w-3.5" />
              {formatPortfolioDateRange(edu.startDate, edu.endDate, "Ongoing") || "Education"}
            </div>
            <h3 className={cn("mt-1.5 text-base font-semibold", surface.ink)}>
              {edu.degree}
              {edu.fieldOfStudy ? ` in ${edu.fieldOfStudy}` : ""}
            </h3>
            <p className={cn("text-sm", surface.subtle)}>{edu.institution}</p>
            {edu.description && <p className={cn("mt-2 text-xs leading-relaxed", surface.muted)}>{edu.description}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}

function EmptyPortfolioState({ surface }: { surface: ResolvedPortfolioStyle["surface"] }) {
  return (
    <div className={cn("my-12 rounded-2xl border p-10 text-center", surface.card)}>
      <p className={cn("text-sm font-medium", surface.ink)}>Your portfolio canvas is ready</p>
      <p className={cn("mt-1.5 text-xs", surface.muted)}>
        Enable sections or add projects, skills, and experience in your Career Profile to populate this page.
      </p>
    </div>
  );
}

/**
 * 1. BASIC (Free) — Minimal single-column developer portfolio.
 */
export function BasicTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);
  const featured = portfolio.projects.filter((p) => p.featured);
  const standard = portfolio.projects.filter((p) => !p.featured);
  const hasAny =
    Boolean(portfolio.name || portfolio.headline || portfolio.about) ||
    portfolio.projects.length > 0 ||
    portfolio.skills.length > 0 ||
    portfolio.experience.length > 0;

  return (
    <div className="mx-auto max-w-3xl">
      <section className="mx-auto max-w-xl pb-12 pt-12 text-center sm:pt-16">
        <div className="flex flex-col items-center space-y-5">
          {(safeProfileImage || portfolio.name) && (
            <Avatar
              src={safeProfileImage}
              name={portfolio.name}
              onError={onImageError}
              className={cn("h-24 w-24 rounded-full border sm:h-28 sm:w-28", surface.border)}
              fallbackClassName={cn("text-2xl", accent.solidBtn)}
            />
          )}
          <div className="space-y-2">
            {portfolio.name && <h1 className={cn("text-3xl font-semibold tracking-tight sm:text-5xl", surface.ink)}>{portfolio.name}</h1>}
            {portfolio.headline && <p className={cn("text-base sm:text-lg", surface.subtle)}>{portfolio.headline}</p>}
          </div>
          {(portfolio.location || portfolio.availability) && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              {portfolio.availability && (
                <span className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium", accent.bgSoft, accent.borderSoft, accentText)}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", accent.bar)} />
                  {portfolio.availability}
                </span>
              )}
              {portfolio.location && (
                <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1", surface.pill)}>
                  <MapPin className="h-3.5 w-3.5 opacity-75" />
                  {portfolio.location}
                </span>
              )}
            </div>
          )}
          {links.length > 0 && (
            <div className="w-full space-y-2 pt-2">
              {links.map((link, idx) => {
                const Icon = getCategoryIcon(link.category);
                return (
                  <a
                    key={`${link.label}-${idx}`}
                    href={link.safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn("group flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-left transition-colors", surface.card, surface.cardHover)}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon className={cn("h-4 w-4 shrink-0", accentText)} />
                      <span className="min-w-0">
                        <span className={cn("block truncate text-sm font-medium", surface.ink)}>{link.label}</span>
                        {link.description && <span className={cn("block truncate text-xs", surface.muted)}>{link.description}</span>}
                      </span>
                    </span>
                    <ChevronRight className={cn("h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5", surface.muted)} />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {!hasAny && <EmptyPortfolioState surface={surface} />}

      {showSection("about") && portfolio.about && (
        <section id="about" className={cn("border-t py-12", surface.border)}>
          <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>About</h2>
          <div className="mt-4 space-y-3">
            {splitParagraphLines(portfolio.about).map((line, i) => (
              <p key={i} className={cn("text-[15px] leading-7", surface.subtle)}>{line}</p>
            ))}
          </div>
        </section>
      )}

      {showSection("projects") && portfolio.projects.length > 0 && (
        <section id="projects" className={cn("border-t py-12", surface.border)}>
          <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>Selected Work</h2>
          <div className="mt-6 space-y-4">
            {[...featured, ...standard].map((project, idx) => {
              const safeGh = getSafeExternalUrl(project.githubUrl);
              const safeLive = getSafeExternalUrl(project.projectUrl);
              return (
                <article key={`${project.name}-${idx}`} className={cn("rounded-2xl border p-5 sm:p-6 space-y-3", surface.card)}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className={cn("text-lg font-semibold", surface.ink)}>{project.name}</h3>
                      {project.featured && (
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-medium", accent.bgSoft, accent.borderSoft, accentText)}>
                          Featured
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      {safeLive && (
                        <a href={safeLive} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium", accent.solidBtn)}>
                          Live <ArrowUpRight className="h-3 w-3" />
                        </a>
                      )}
                      {safeGh && (
                        <a href={safeGh} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium", surface.pill)}>
                          <Github className="h-3 w-3" /> Code
                        </a>
                      )}
                    </div>
                  </div>
                  <p className={cn("text-sm leading-relaxed", surface.subtle)}>{project.description}</p>
                  {project.technologies.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {project.technologies.map((tech) => (
                        <span key={tech} className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px]", surface.pill)}>{tech}</span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 2. PROFILE CARD (Free) — Digital business card with identity header, stat bar, and tabbed views.
 */
export function ProfileCardTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);
  const [activeTab, setActiveTab] = useState<"overview" | "work" | "stack">("overview");

  return (
    <div className="mx-auto max-w-2xl py-10 space-y-6">
      <div className={cn("overflow-hidden rounded-3xl border", surface.card)}>
        <div className={cn("h-24 border-b bg-gradient-to-r", surface.border, accent.wash)} />
        <div className="-mt-12 px-6 pb-6 sm:px-8">
          <div className="flex flex-col items-center text-center sm:flex-row sm:items-end sm:text-left sm:justify-between gap-4">
            <div className="flex flex-col items-center sm:flex-row sm:items-end gap-4">
              <Avatar
                src={safeProfileImage}
                name={portfolio.name}
                onError={onImageError}
                className={cn("h-24 w-24 rounded-2xl border-4", surface.isLight ? "border-white shadow-md" : "border-[#09090b]")}
                fallbackClassName={cn("text-2xl", accent.solidBtn)}
              />
              <div className="space-y-1 pb-1">
                {portfolio.name && <h1 className={cn("text-2xl font-semibold tracking-tight sm:text-3xl", surface.ink)}>{portfolio.name}</h1>}
                {portfolio.headline && <p className={cn("text-sm", surface.subtle)}>{portfolio.headline}</p>}
                {portfolio.location && (
                  <p className={cn("inline-flex items-center gap-1 text-xs", surface.muted)}>
                    <MapPin className="h-3 w-3" /> {portfolio.location}
                  </p>
                )}
              </div>
            </div>
            {portfolio.availability && (
              <span className={cn("rounded-full border px-3 py-1 text-xs font-medium", accent.bgSoft, accent.borderSoft, accentText)}>
                {portfolio.availability}
              </span>
            )}
          </div>

          <div className={cn("mt-6 grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-y-0 sm:divide-x rounded-2xl border py-3.5 text-center tabular-nums", surface.cardSoft, surface.divideX, surface.divideY)}>
            <div className="py-1"><p className={cn("text-xl font-semibold", surface.ink)}>{portfolio.projects.length}</p><p className={cn("text-[11px]", surface.muted)}>Projects</p></div>
            <div className="py-1"><p className={cn("text-xl font-semibold", surface.ink)}>{portfolio.skills.length}</p><p className={cn("text-[11px]", surface.muted)}>Skills</p></div>
            <div className="py-1"><p className={cn("text-xl font-semibold", surface.ink)}>{portfolio.experience.length}</p><p className={cn("text-[11px]", surface.muted)}>Roles</p></div>
            <div className="py-1"><p className={cn("text-xl font-semibold", surface.ink)}>{portfolio.education.length}</p><p className={cn("text-[11px]", surface.muted)}>Degrees</p></div>
          </div>

          <div className={cn("mt-5 flex gap-1 rounded-xl border p-1", surface.cardSoft)} role="tablist" aria-label="Profile sections">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "work", label: "Work & Roles" },
                { id: "stack", label: "Stack & Edu" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  activeTab === tab.id ? accent.solidBtn : cn(surface.muted, "hover:opacity-100"),
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-5">
            {activeTab === "overview" && (
              <div className="space-y-5">
                {showSection("about") && portfolio.about && (
                  <p className={cn("text-sm leading-7", surface.subtle)}>{portfolio.about}</p>
                )}
                {links.length > 0 && (
                  <div className={cn("divide-y overflow-hidden rounded-2xl border", surface.cardSoft, surface.divideY)}>
                    {links.map((link, idx) => {
                      const Icon = getCategoryIcon(link.category);
                      return (
                        <a
                          key={idx}
                          href={link.safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn("flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors", surface.ink, surface.cardHover)}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <Icon className={cn("h-4 w-4 shrink-0", accentText)} />
                            <span className="truncate font-medium">{link.label}</span>
                          </span>
                          <ChevronRight className={cn("h-4 w-4 shrink-0", surface.muted)} />
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === "work" && (
              <div className="space-y-4">
                {showSection("projects") && portfolio.projects.map((p, i) => (
                  <article key={i} className={cn("rounded-xl border p-4 space-y-2", surface.cardSoft)}>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className={cn("text-sm font-semibold", surface.ink)}>{p.name}</h3>
                      <div className="flex gap-1.5">
                        {getSafeExternalUrl(p.projectUrl) && (
                          <a href={getSafeExternalUrl(p.projectUrl)!} target="_blank" rel="noopener noreferrer" className={cn("text-xs font-medium", accentText)}>Live ↗</a>
                        )}
                        {getSafeExternalUrl(p.githubUrl) && (
                          <a href={getSafeExternalUrl(p.githubUrl)!} target="_blank" rel="noopener noreferrer" className={cn("text-xs", surface.muted)}>Code</a>
                        )}
                      </div>
                    </div>
                    <p className={cn("text-xs leading-relaxed", surface.subtle)}>{p.description}</p>
                  </article>
                ))}
                {showSection("experience") && portfolio.experience.map((e, i) => (
                  <article key={`exp-${i}`} className={cn("rounded-xl border p-4 space-y-1", surface.cardSoft)}>
                    <p className={cn("text-sm font-semibold", surface.ink)}>{e.designation} · {e.company}</p>
                    <p className={cn("font-mono text-[11px]", surface.muted)}>{formatPortfolioDateRange(e.startDate, e.endDate)}</p>
                    <p className={cn("text-xs leading-relaxed pt-1", surface.subtle)}>{e.description}</p>
                  </article>
                ))}
                {portfolio.projects.length === 0 && portfolio.experience.length === 0 && (
                  <p className={cn("text-center text-xs py-6", surface.muted)}>No work or project entries enabled yet.</p>
                )}
              </div>
            )}

            {activeTab === "stack" && (
              <div className="space-y-5">
                {showSection("skills") && portfolio.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {portfolio.skills.map((s) => (
                      <span key={s} className={cn("rounded-md border px-2.5 py-1 text-xs font-medium", surface.pill)}>{s}</span>
                    ))}
                  </div>
                )}
                {showSection("education") && portfolio.education.map((edu, idx) => (
                  <div key={idx} className={cn("rounded-xl border p-4", surface.cardSoft)}>
                    <p className={cn("text-sm font-semibold", surface.ink)}>{edu.degree} in {edu.fieldOfStudy}</p>
                    <p className={cn("text-xs", surface.muted)}>{edu.institution}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 3. PRODUCT CARDS (Pro) — Project-first visual showcase grid with prominent CTAs.
 */
export function ProductCardsTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);

  return (
    <div className="space-y-2 py-8">
      <section className={cn("flex flex-col gap-5 rounded-3xl border p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8", surface.card)}>
        <div className="flex items-center gap-4">
          <Avatar
            src={safeProfileImage}
            name={portfolio.name}
            onError={onImageError}
            className={cn("h-16 w-16 rounded-2xl border", surface.border)}
            fallbackClassName={cn("text-xl", accent.solidBtn)}
          />
          <div>
            {portfolio.name && <h1 className={cn("text-2xl font-semibold tracking-tight sm:text-3xl", surface.ink)}>{portfolio.name}</h1>}
            {portfolio.headline && <p className={cn("mt-0.5 text-sm", surface.subtle)}>{portfolio.headline}</p>}
            {portfolio.location && <p className={cn("mt-1 text-xs", surface.muted)}>{portfolio.location}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {links.slice(0, 3).map((link, i) => (
            <a key={i} href={link.safeUrl} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium", surface.secondaryBtn)}>
              {link.label} <ArrowUpRight className="h-3 w-3" />
            </a>
          ))}
        </div>
      </section>

      {showSection("projects") && portfolio.projects.length > 0 && (
        <section id="projects" className="pt-10 pb-8">
          <div className="mb-6 flex items-baseline justify-between gap-2">
            <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>Featured Builds &amp; Products</h2>
            <span className={cn("font-mono text-xs tabular-nums", surface.muted)}>{portfolio.projects.length} shipped</span>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {portfolio.projects.map((project, idx) => {
              const safeLive = getSafeExternalUrl(project.projectUrl);
              const safeGh = getSafeExternalUrl(project.githubUrl);
              return (
                <article key={`${project.name}-${idx}`} className={cn("flex flex-col overflow-hidden rounded-3xl border transition-transform hover:-translate-y-0.5", surface.card)}>
                  <div className={cn("relative flex h-32 items-end justify-between border-b bg-gradient-to-br p-5", surface.border, accent.wash)}>
                    <span className={cn("text-4xl font-bold tracking-tight opacity-25 select-none", surface.ink)}>
                      {getInitials(project.name)}
                    </span>
                    <div className="flex items-center gap-2">
                      {project.featured && (
                        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-medium", accent.bgSoft, accent.borderSoft, accentText)}>
                          <Sparkles className="h-3 w-3" /> Featured
                        </span>
                      )}
                      <span className={cn("font-mono text-xs tabular-nums", surface.muted)}>
                        #{String(idx + 1).padStart(2, "0")}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-5 p-6">
                    <div className="space-y-2.5">
                      <h3 className={cn("text-xl font-semibold tracking-tight", surface.ink)}>{project.name}</h3>
                      <p className={cn("text-sm leading-relaxed", surface.subtle)}>{project.description}</p>
                      {project.technologies.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {project.technologies.map((tech) => (
                            <span key={tech} className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px]", surface.pill)}>{tech}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    {(safeLive || safeGh) && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {safeLive && (
                          <a href={safeLive} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold", accent.solidBtn)}>
                            Launch App <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {safeGh && (
                          <a href={safeGh} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium", surface.secondaryBtn)}>
                            <Github className="h-3.5 w-3.5" /> View Source
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {showSection("about") && portfolio.about && (
        <section id="about" className={cn("border-t py-10", surface.border)}>
          <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>About</h2>
          <p className={cn("mt-3 max-w-3xl text-sm leading-7", surface.subtle)}>{portfolio.about}</p>
        </section>
      )}
      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 4. LEADERBOARD (Pro) — Achievement- & milestone-focused executive index (zero gaming UI).
 */
export function LeaderboardTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);
  const milestoneCount = portfolio.achievements.length + portfolio.certifications.length;

  return (
    <div className="mx-auto max-w-4xl py-10 space-y-6">
      <section className={cn("flex flex-col gap-5 rounded-2xl border p-6 sm:flex-row sm:items-center sm:justify-between", surface.card)}>
        <div className="flex items-center gap-4">
          <Avatar
            src={safeProfileImage}
            name={portfolio.name}
            onError={onImageError}
            className={cn("h-14 w-14 rounded-full border", surface.border)}
            fallbackClassName={cn("text-lg", accent.solidBtn)}
          />
          <div>
            {portfolio.name && <h1 className={cn("text-2xl font-semibold tracking-tight", surface.ink)}>{portfolio.name}</h1>}
            {portfolio.headline && <p className={cn("text-sm", surface.subtle)}>{portfolio.headline}</p>}
          </div>
        </div>
        {portfolio.location && <span className={cn("text-xs", surface.muted)}>{portfolio.location}</span>}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
        {[
          { label: "Projects Shipped", value: portfolio.projects.length },
          { label: "Roles Held", value: portfolio.experience.length },
          { label: "Core Skills", value: portfolio.skills.length },
          { label: "Milestones", value: milestoneCount },
        ].map((metric) => (
          <div key={metric.label} className={cn("rounded-2xl border p-4", surface.card)}>
            <p className={cn("font-mono text-2xl font-semibold", accentText)}>{metric.value}</p>
            <p className={cn("mt-1 text-[11px] uppercase tracking-wider", surface.muted)}>{metric.label}</p>
          </div>
        ))}
      </div>

      {showSection("achievements") && portfolio.achievements.length > 0 && (
        <section id="achievements" className={cn("overflow-hidden rounded-2xl border", surface.card)}>
          <div className={cn("border-b px-5 py-3.5", surface.border)}>
            <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>Key Achievements</h2>
          </div>
          <div className={cn("divide-y", surface.divideY)}>
            {portfolio.achievements.map((item, idx) => (
              <div key={idx} className="flex items-start gap-4 px-5 py-4">
                <span className={cn("w-7 font-mono text-xs font-semibold tabular-nums pt-0.5", surface.muted)}>
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-semibold", surface.ink)}>{item.title}</p>
                  {item.description && <p className={cn("mt-0.5 text-xs", surface.subtle)}>{item.description}</p>}
                </div>
                {item.metric && (
                  <span className={cn("shrink-0 rounded-md border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums", accent.bgSoft, accent.borderSoft, accentText)}>
                    {item.metric}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {showSection("projects") && portfolio.projects.length > 0 && (
        <section id="projects" className={cn("overflow-hidden rounded-2xl border", surface.card)}>
          <div className={cn("border-b px-5 py-3.5", surface.border)}>
            <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>Ranked Work Index</h2>
          </div>
          <div className={cn("divide-y", surface.divideY)}>
            {portfolio.projects.map((project, idx) => {
              const safeLive = getSafeExternalUrl(project.projectUrl);
              const safeGh = getSafeExternalUrl(project.githubUrl);
              return (
                <div key={idx} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-4 min-w-0">
                    <span className={cn("w-7 shrink-0 font-mono text-xs font-semibold tabular-nums pt-0.5", accentText)}>
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <p className={cn("text-sm font-semibold", surface.ink)}>{project.name}</p>
                      <p className={cn("mt-0.5 line-clamp-2 text-xs", surface.subtle)}>{project.description}</p>
                      {project.technologies.length > 0 && (
                        <p className={cn("mt-1 font-mono text-[11px]", surface.muted)}>
                          {project.technologies.slice(0, 5).join(" · ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2 pl-11 sm:pl-0">
                    {safeLive && (
                      <a href={safeLive} target="_blank" rel="noopener noreferrer" className={cn("rounded-lg px-3 py-1.5 text-xs font-medium", accent.solidBtn)}>Live</a>
                    )}
                    {safeGh && (
                      <a href={safeGh} target="_blank" rel="noopener noreferrer" className={cn("rounded-lg border px-3 py-1.5 text-xs font-medium", surface.secondaryBtn)}>Source</a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {links.length > 0 && (
        <div className={cn("divide-y overflow-hidden rounded-2xl border", surface.card, surface.divideY)}>
          {links.map((link, idx) => {
            const Icon = getCategoryIcon(link.category);
            return (
              <a key={idx} href={link.safeUrl} target="_blank" rel="noopener noreferrer" className={cn("flex items-center justify-between gap-3 px-5 py-3 text-sm transition-colors", surface.ink, surface.cardHover)}>
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={cn("h-4 w-4 shrink-0", accentText)} />
                  <span className="truncate font-medium">{link.label}</span>
                </span>
                <span className={cn("text-[11px] uppercase tracking-wider", surface.muted)}>{link.category}</span>
              </a>
            );
          })}
        </div>
      )}

      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 5. CAROUSEL (Pro) — Keyboard-accessible interactive project spotlight + supporting sections.
 */
export function CarouselTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const [activeIndex, setActiveIndex] = useState(0);
  const count = portfolio.projects.length;
  const activeProject = count > 0 ? portfolio.projects[activeIndex % count] : null;
  const goPrev = () => setActiveIndex((prev) => (prev - 1 + count) % count);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % count);

  return (
    <div className="mx-auto max-w-4xl py-10 space-y-6">
      <section className="text-center space-y-3 py-4">
        {safeProfileImage && (
          <Avatar src={safeProfileImage} name={portfolio.name} onError={onImageError} className={cn("mx-auto h-16 w-16 rounded-full border", surface.border)} />
        )}
        {portfolio.name && <h1 className={cn("text-3xl font-semibold tracking-tight sm:text-4xl", surface.ink)}>{portfolio.name}</h1>}
        {portfolio.headline && <p className={cn("text-sm sm:text-base", surface.subtle)}>{portfolio.headline}</p>}
      </section>

      {showSection("projects") && activeProject && (
        <section
          id="projects"
          aria-label="Project spotlight carousel"
          onKeyDown={(e) => {
            if (count <= 1) return;
            if (e.key === "ArrowLeft") goPrev();
            if (e.key === "ArrowRight") goNext();
          }}
          className="space-y-4"
        >
          <div
            tabIndex={0}
            className={cn("overflow-hidden rounded-3xl border bg-gradient-to-br p-7 sm:p-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400", surface.card, accent.wash)}
          >
            <div className="flex items-center justify-between text-xs">
              <span className={cn("inline-flex items-center gap-1.5 font-mono tabular-nums", accentText)}>
                <Sparkles className="h-3.5 w-3.5" />
                {String((activeIndex % count) + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
              </span>
              {activeProject.featured && (
                <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-medium", accent.bgSoft, accent.borderSoft, accentText)}>
                  Featured Case Study
                </span>
              )}
            </div>
            <h2 className={cn("mt-5 text-2xl font-semibold tracking-tight sm:text-3xl", surface.ink)}>
              {activeProject.name}
            </h2>
            <p className={cn("mt-3 max-w-2xl text-sm leading-7 sm:text-base", surface.subtle)}>
              {activeProject.description}
            </p>
            {activeProject.technologies.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-1.5">
                {activeProject.technologies.map((tech) => (
                  <span key={tech} className={cn("rounded-md border px-2.5 py-1 font-mono text-[11px]", surface.pill)}>{tech}</span>
                ))}
              </div>
            )}
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {getSafeExternalUrl(activeProject.projectUrl) && (
                  <a href={getSafeExternalUrl(activeProject.projectUrl)!} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold", accent.solidBtn)}>
                    Live Demo <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {getSafeExternalUrl(activeProject.githubUrl) && (
                  <a href={getSafeExternalUrl(activeProject.githubUrl)!} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium", surface.secondaryBtn)}>
                    <Github className="h-3.5 w-3.5" /> Source
                  </a>
                )}
              </div>
              {count > 1 && (
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Previous project" onClick={goPrev} className={cn("flex h-9 w-9 items-center justify-center rounded-xl border transition-colors", surface.secondaryBtn)}>
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="Next project" onClick={goNext} className={cn("flex h-9 w-9 items-center justify-center rounded-xl border transition-colors", surface.secondaryBtn)}>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {count > 1 && (
            <div className="flex items-center justify-center gap-2">
              {portfolio.projects.map((p, idx) => (
                <button
                  key={`${p.name}-${idx}`}
                  type="button"
                  aria-label={`View slide ${idx + 1}: ${p.name}`}
                  onClick={() => setActiveIndex(idx)}
                  className={cn(
                    "h-2 rounded-full transition-all cursor-pointer",
                    idx === activeIndex % count ? cn("w-7", accent.bar) : "w-2 bg-zinc-500/35",
                  )}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {showSection("about") && portfolio.about && (
        <section id="about" className={cn("border-t py-10", surface.border)}>
          <h2 className={cn("text-xs font-semibold uppercase tracking-[0.16em]", accentText)}>About</h2>
          <p className={cn("mt-3 text-sm leading-7", surface.subtle)}>{portfolio.about}</p>
        </section>
      )}
      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 6. EDITORIAL (Pro) — Magazine cover monograph with serif display masthead & numbered chapters.
 */
export function EditorialTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accentText, accent } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);

  return (
    <div className="mx-auto max-w-4xl py-10 space-y-6">
      <div className={cn("flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-[11px] font-medium uppercase tracking-[0.2em]", surface.border, surface.muted)}>
        <span>Monograph &amp; Selected Works</span>
        <span>{portfolio.location || portfolio.availability || "Portfolio Edition"}</span>
      </div>

      <section className="grid gap-10 py-6 md:grid-cols-[1.5fr_1fr] md:items-end">
        <div className="space-y-4">
          {portfolio.name && (
            <h1 className={cn("font-serif text-5xl font-medium tracking-tight leading-[1.03] sm:text-6xl", surface.ink)}>
              {portfolio.name}
            </h1>
          )}
          {portfolio.headline && (
            <p className={cn("font-serif text-xl italic", accentText)}>{portfolio.headline}</p>
          )}
          {showSection("about") && portfolio.about && (
            <p className={cn("max-w-xl border-l-2 pl-4 font-serif text-base leading-8", accent.borderSoft, surface.subtle)}>
              {portfolio.about}
            </p>
          )}
          {links.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-2 text-xs font-medium">
              {links.map((link, i) => (
                <a key={i} href={link.safeUrl} target="_blank" rel="noopener noreferrer" className={cn("underline underline-offset-4 transition-opacity hover:opacity-75", surface.ink)}>
                  {link.label}
                </a>
              ))}
            </div>
          )}
        </div>
        {safeProfileImage && (
          <Avatar src={safeProfileImage} name={portfolio.name} onError={onImageError} className={cn("h-72 w-full rounded-sm border grayscale contrast-105", surface.border)} />
        )}
      </section>

      {showSection("projects") && portfolio.projects.length > 0 && (
        <section id="projects" className={cn("border-t py-12", surface.border)}>
          <p className={cn("font-mono text-[11px] uppercase tracking-[0.2em]", surface.muted)}>Chapter 01</p>
          <h2 className={cn("mt-1 font-serif text-3xl font-medium", surface.ink)}>Selected Work</h2>
          <div className={cn("mt-8 divide-y", surface.divideY)}>
            {portfolio.projects.map((project, idx) => (
              <article key={idx} className="grid gap-4 py-6 md:grid-cols-[120px_1fr]">
                <span className={cn("font-serif text-2xl italic tabular-nums", accentText)}>
                  {String(idx + 1).padStart(2, "0")}.
                </span>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className={cn("font-serif text-2xl font-medium", surface.ink)}>{project.name}</h3>
                    <div className="flex gap-3 text-xs">
                      {getSafeExternalUrl(project.projectUrl) && (
                        <a href={getSafeExternalUrl(project.projectUrl)!} target="_blank" rel="noopener noreferrer" className={cn("underline underline-offset-4", accentText)}>Live Demo</a>
                      )}
                      {getSafeExternalUrl(project.githubUrl) && (
                        <a href={getSafeExternalUrl(project.githubUrl)!} target="_blank" rel="noopener noreferrer" className={cn("underline underline-offset-4", surface.muted)}>Source</a>
                      )}
                    </div>
                  </div>
                  <p className={cn("text-sm leading-7", surface.subtle)}>{project.description}</p>
                  {project.technologies.length > 0 && (
                    <p className={cn("font-serif text-xs italic", surface.muted)}>{project.technologies.join(", ")}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {showSection("experience") && (
        <section id="experience" className={cn("border-t py-12", surface.border)}>
          <p className={cn("font-mono text-[11px] uppercase tracking-[0.2em]", surface.muted)}>Chapter 02</p>
          <h2 className={cn("mt-1 font-serif text-3xl font-medium", surface.ink)}>Curriculum Vitae</h2>
          <div className={cn("mt-8 divide-y", surface.divideY)}>
            {portfolio.experience.map((exp, i) => (
              <article key={i} className="grid gap-3 py-5 md:grid-cols-[180px_1fr]">
                <span className={cn("font-serif text-sm italic", surface.muted)}>
                  {formatPortfolioDateRange(exp.startDate, exp.endDate) || "—"}
                </span>
                <div className="space-y-1">
                  <h3 className={cn("font-serif text-xl font-medium", surface.ink)}>{exp.designation}</h3>
                  <p className={cn("text-xs uppercase tracking-[0.14em]", accentText)}>{exp.company}</p>
                  <p className={cn("pt-1 text-sm leading-7", surface.subtle)}>{exp.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} heading="Correspondence" />}
    </div>
  );
}

/**
 * 7. BENTO (Business) — Asymmetric multi-span widget grid balancing identity, projects, and metrics.
 */
export function BentoTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);
  const skillGroups = groupSkillsByCategory(portfolio.skills);

  return (
    <div className="py-10 space-y-4">
      <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-4">
        <div className={cn("rounded-3xl border p-6 lg:col-span-2 flex flex-col justify-between gap-5", surface.card)}>
          <div className="flex items-center gap-4">
            <Avatar src={safeProfileImage} name={portfolio.name} onError={onImageError} className={cn("h-16 w-16 rounded-2xl border", surface.border)} fallbackClassName={cn("text-xl", accent.solidBtn)} />
            <div className="min-w-0">
              {portfolio.name && <h1 className={cn("truncate text-2xl font-semibold tracking-tight sm:text-3xl", surface.ink)}>{portfolio.name}</h1>}
              {portfolio.headline && <p className={cn("truncate text-xs sm:text-sm", surface.subtle)}>{portfolio.headline}</p>}
            </div>
          </div>
          {showSection("about") && portfolio.about && (
            <p className={cn("line-clamp-3 text-sm leading-relaxed", surface.subtle)}>{portfolio.about}</p>
          )}
        </div>

        <div className={cn("rounded-3xl border bg-gradient-to-br p-6 flex flex-col justify-between gap-4", surface.card, accent.wash)}>
          <span className={cn("text-[11px] font-semibold uppercase tracking-wider", accentText)}>Status</span>
          <div>
            <p className={cn("text-lg font-semibold", surface.ink)}>{portfolio.availability || "Open to Connect"}</p>
            {portfolio.location && <p className={cn("mt-1 text-xs", surface.muted)}>{portfolio.location}</p>}
          </div>
        </div>

        <div className={cn("rounded-3xl border p-6 flex flex-col justify-between gap-4 tabular-nums", surface.cardSoft)}>
          <span className={cn("text-[11px] font-semibold uppercase tracking-wider", surface.muted)}>Snapshot</span>
          <div className="grid grid-cols-2 gap-3">
            <div><p className={cn("text-2xl font-semibold", accentText)}>{portfolio.projects.length}</p><p className={cn("text-[11px]", surface.muted)}>Projects</p></div>
            <div><p className={cn("text-2xl font-semibold", surface.ink)}>{skillGroups.length}</p><p className={cn("text-[11px]", surface.muted)}>Domains</p></div>
          </div>
        </div>

        {showSection("projects") && portfolio.projects.slice(0, 4).map((project, idx) => (
          <article key={`${project.name}-${idx}`} className={cn("rounded-3xl border p-6 flex flex-col justify-between gap-4", surface.card, idx === 0 ? "lg:col-span-2" : "lg:col-span-2")}>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className={cn("text-lg font-semibold", surface.ink)}>{project.name}</h2>
                {project.featured && <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-medium", accent.bgSoft, accent.borderSoft, accentText)}>Featured</span>}
              </div>
              <p className={cn("text-sm leading-relaxed", surface.subtle)}>{project.description}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {project.technologies.slice(0, 4).map((tech) => (
                  <span key={tech} className={cn("rounded-md border px-2 py-0.5 font-mono text-[10px]", surface.pill)}>{tech}</span>
                ))}
              </div>
              <div className="flex gap-2">
                {getSafeExternalUrl(project.projectUrl) && (
                  <a href={getSafeExternalUrl(project.projectUrl)!} target="_blank" rel="noopener noreferrer" className={cn("text-xs font-semibold", accentText)}>Live ↗</a>
                )}
                {getSafeExternalUrl(project.githubUrl) && (
                  <a href={getSafeExternalUrl(project.githubUrl)!} target="_blank" rel="noopener noreferrer" className={cn("text-xs", surface.muted)}>Source</a>
                )}
              </div>
            </div>
          </article>
        ))}

        {links.length > 0 && (
          <div className={cn("rounded-3xl border p-5 md:col-span-2 lg:col-span-4", surface.cardSoft)}>
            <div className="flex flex-wrap gap-2">
              {links.map((link, idx) => {
                const Icon = getCategoryIcon(link.category);
                return (
                  <a key={idx} href={link.safeUrl} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium", surface.secondaryBtn)}>
                    <Icon className="h-3.5 w-3.5" /> {link.label}
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} />}
    </div>
  );
}

/**
 * 8. BOUTIQUE (Business) — Refined studio layout with alternating two-column feature bands.
 */
export function BoutiqueTemplate(props: FullTemplateProps) {
  const { portfolio, style, safeProfileImage, safeResumeUrl, onImageError, showSection } = props;
  const { surface, accent, accentText } = style;
  const links = getAllPublicLinks(portfolio, safeResumeUrl);

  return (
    <div className="py-10 space-y-6">
      <section className={cn("relative overflow-hidden rounded-3xl border p-8 sm:p-12", surface.card)}>
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0",
            surface.isLight
              ? "bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] opacity-50"
              : "bg-[radial-gradient(rgba(255,255,255,0.16)_1px,transparent_1px)] opacity-35",
          )}
          style={{ backgroundSize: "24px 24px" }}
        />
        <div className="relative flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl space-y-4">
            {portfolio.availability && (
              <span className={cn("inline-block rounded-full border px-3 py-1 text-[11px] font-medium uppercase tracking-wider", accent.bgSoft, accent.borderSoft, accentText)}>
                {portfolio.availability}
              </span>
            )}
            {portfolio.name && <h1 className={cn("text-4xl font-semibold tracking-tight sm:text-5xl", surface.ink)}>{portfolio.name}</h1>}
            {portfolio.headline && <p className={cn("text-base sm:text-lg", surface.subtle)}>{portfolio.headline}</p>}
            {portfolio.location && <p className={cn("text-xs", surface.muted)}>{portfolio.location}</p>}
            {links.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {links.map((link, idx) => (
                  <a key={idx} href={link.safeUrl} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium", surface.secondaryBtn)}>
                    {link.label} <ArrowUpRight className="h-3 w-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
          {safeProfileImage && (
            <Avatar src={safeProfileImage} name={portfolio.name} onError={onImageError} className={cn("h-32 w-32 rounded-3xl border shadow-sm sm:h-40 sm:w-40", surface.border)} />
          )}
        </div>
      </section>

      {showSection("about") && portfolio.about && (
        <section id="about" className={cn("border-t py-12", surface.border)}>
          <div className="grid gap-6 md:grid-cols-[200px_1fr]">
            <h2 className={cn("text-xs font-semibold uppercase tracking-[0.18em]", accentText)}>Perspective</h2>
            <p className={cn("max-w-2xl text-base leading-8", surface.subtle)}>{portfolio.about}</p>
          </div>
        </section>
      )}

      {showSection("projects") && portfolio.projects.length > 0 && (
        <section id="projects" className={cn("border-t py-12 space-y-10", surface.border)}>
          <h2 className={cn("text-xs font-semibold uppercase tracking-[0.18em]", accentText)}>Signature Work</h2>
          {portfolio.projects.map((project, idx) => {
            const flip = idx % 2 === 1;
            const safeLive = getSafeExternalUrl(project.projectUrl);
            const safeGh = getSafeExternalUrl(project.githubUrl);
            return (
              <article key={`${project.name}-${idx}`} className="grid gap-6 md:grid-cols-2 md:items-center">
                <div className={cn("flex h-44 flex-col justify-between rounded-3xl border bg-gradient-to-br p-6", surface.card, accent.wash, flip && "md:order-2")}>
                  <span className={cn("font-mono text-xs tabular-nums", accentText)}>Case {String(idx + 1).padStart(2, "0")}</span>
                  <span className={cn("text-3xl font-semibold tracking-tight", surface.ink)}>{project.name}</span>
                </div>
                <div className={cn("space-y-3", flip && "md:order-1")}>
                  <h3 className={cn("text-2xl font-semibold tracking-tight", surface.ink)}>{project.name}</h3>
                  <p className={cn("text-sm leading-7", surface.subtle)}>{project.description}</p>
                  {project.technologies.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {project.technologies.map((tech) => (
                        <span key={tech} className={cn("rounded-full border px-2.5 py-0.5 font-mono text-[11px]", surface.pill)}>{tech}</span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {safeLive && (
                      <a href={safeLive} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold", accent.solidBtn)}>
                        Explore Live <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {safeGh && (
                      <a href={safeGh} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium", surface.secondaryBtn)}>
                        <Github className="h-3.5 w-3.5" /> Repository
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {showSection("experience") && <SharedExperienceTimeline portfolio={portfolio} style={style} />}
      {showSection("skills") && <SharedSkillsGrid portfolio={portfolio} style={style} />}
      {showSection("education") && <SharedEducationGrid portfolio={portfolio} style={style} />}
      {showSection("certifications") && <SharedCertsSection portfolio={portfolio} style={style} />}
      {showSection("achievements") && <SharedAchievementsSection portfolio={portfolio} style={style} />}
      {showSection("videos") && <SharedVideosSection portfolio={portfolio} style={style} />}
      {showSection("contact") && <SharedContactSection portfolio={portfolio} style={style} heading="Start a conversation" />}
    </div>
  );
}

/**
 * Miniature layout thumbnail used inside the Template Selection UI.
 */
export function TemplateMiniPreview({ templateId }: { templateId: PortfolioTemplateId }) {
  switch (templateId) {
    case "basic":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-3 flex flex-col items-center justify-center gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          <div className="h-5 w-5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          <div className="h-1.5 w-14 rounded bg-zinc-900/70 dark:bg-zinc-200/70" />
          <div className="h-3 w-full rounded bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-white/10" />
          <div className="h-3 w-full rounded bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-white/10" />
        </div>
      );
    case "profile-card":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-100 p-2.5 flex items-center justify-center dark:border-white/10 dark:bg-zinc-950">
          <div className="h-full w-24 rounded-lg border border-zinc-200 bg-white overflow-hidden dark:border-white/10 dark:bg-zinc-900">
            <div className="h-5 bg-zinc-100 border-b border-zinc-200 dark:bg-white/5 dark:border-white/10" />
            <div className="-mt-2.5 mx-auto h-5 w-5 rounded bg-zinc-900 dark:bg-zinc-200" />
            <div className="mt-2 mx-2 grid grid-cols-3 gap-1">
              <div className="h-2 rounded bg-zinc-200 dark:bg-white/20" />
              <div className="h-2 rounded bg-zinc-200 dark:bg-white/20" />
              <div className="h-2 rounded bg-zinc-200 dark:bg-white/20" />
            </div>
            <div className="mt-2 mx-2 h-2 rounded bg-zinc-100 dark:bg-white/10" />
          </div>
        </div>
      );
    case "product-cards":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 grid grid-cols-2 gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          <div className="rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          <div className="rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          <div className="rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          <div className="rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
        </div>
      );
    case "leaderboard":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-3 flex flex-col justify-center gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          {["w-10", "w-12", "w-8"].map((w, i) => (
            <div key={i} className="h-3.5 w-full rounded border border-zinc-200 bg-white flex items-center px-1.5 gap-1.5 dark:border-white/10 dark:bg-zinc-900">
              <span className="h-1.5 w-2 rounded bg-zinc-400 dark:bg-zinc-500" />
              <span className={cn("h-1.5 rounded bg-zinc-300 dark:bg-white/30", w)} />
            </div>
          ))}
        </div>
      );
    case "carousel":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-3 flex items-center justify-center gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          <div className="h-11 w-5 rounded border border-zinc-200 bg-zinc-100 scale-90 dark:border-white/10 dark:bg-white/5" />
          <div className="h-14 w-16 rounded-lg border border-zinc-300 bg-white shadow-sm dark:border-white/25 dark:bg-zinc-900" />
          <div className="h-11 w-5 rounded border border-zinc-200 bg-zinc-100 scale-90 dark:border-white/10 dark:bg-white/5" />
        </div>
      );
    case "editorial":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-[#faf8f4] p-3 flex flex-col justify-between">
          <div className="h-px w-full bg-zinc-300" />
          <div className="space-y-1.5">
            <div className="h-2.5 w-20 bg-zinc-900/80" />
            <div className="h-1.5 w-24 bg-zinc-400" />
          </div>
          <div className="h-1.5 w-10 bg-zinc-500" />
        </div>
      );
    case "bento":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 grid grid-cols-3 grid-rows-2 gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          <div className="col-span-2 rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          <div className="rounded-md border border-zinc-200 bg-zinc-100 dark:border-white/10 dark:bg-white/5" />
          <div className="rounded-md border border-zinc-200 bg-zinc-100 dark:border-white/10 dark:bg-white/5" />
          <div className="col-span-2 rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
        </div>
      );
    case "boutique":
      return (
        <div className="h-24 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 flex flex-col gap-1.5 dark:border-white/10 dark:bg-zinc-950">
          <div className="h-10 rounded-md border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          <div className="grid grid-cols-2 gap-1.5 flex-1">
            <div className="rounded border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
            <div className="rounded border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900" />
          </div>
        </div>
      );
  }
}
