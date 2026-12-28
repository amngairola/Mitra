"use client";

import type {
  PortfolioAccentColor,
  PortfolioFontFamily,
  PortfolioTemplateId,
  PortfolioTheme,
  PublicPortfolioDTO,
} from "@applyflow/shared";
import {
  ArrowLeft,
  ArrowUp,
  EyeOff,
  FileText,
  Home,
  Mail,
  Moon,
  Sparkles,
  Sun,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BasicTemplate,
  BentoTemplate,
  BoutiqueTemplate,
  CarouselTemplate,
  EditorialTemplate,
  LeaderboardTemplate,
  ProductCardsTemplate,
  ProfileCardTemplate,
  type FullTemplateProps,
} from "@/components/portfolio/portfolio-templates";
import { resolvePortfolioStyle } from "@/components/portfolio/portfolio-theme";
import { SharePortfolioMenu } from "@/components/portfolio/share-portfolio-menu";
import { Button } from "@/components/ui/button";
import { getInitials } from "@/lib/format";
import { cn, getSafeExternalUrl } from "@/lib/utils";

interface PublicPortfolioViewProps {
  portfolio: PublicPortfolioDTO;
  shareUrl?: string;
  previewMode?: boolean;
  embeddedPreview?: boolean;
  isPublished?: boolean;
  hiddenSections?: string[];
  templateOverride?: PortfolioTemplateId;
  themeOverride?: PortfolioTheme;
  accentOverride?: PortfolioAccentColor;
  fontOverride?: PortfolioFontFamily;
  onBackToEditor?: () => void;
}

export function PublicPortfolioView({
  portfolio,
  shareUrl,
  previewMode = false,
  embeddedPreview = false,
  isPublished = true,
  hiddenSections = [],
  templateOverride,
  themeOverride,
  accentOverride,
  fontOverride,
  onBackToEditor,
}: PublicPortfolioViewProps) {
  const [activeTheme, setActiveTheme] = useState<PortfolioTheme>(
    themeOverride ?? portfolio.theme ?? "navy",
  );
  const [imgFailed, setImgFailed] = useState(false);
  const [resolvedShareUrl, setResolvedShareUrl] = useState(shareUrl ?? "");

  useEffect(() => {
    setActiveTheme(themeOverride ?? portfolio.theme ?? "navy");
  }, [themeOverride, portfolio.theme]);

  useEffect(() => {
    setImgFailed(false);
  }, [portfolio.profileImage]);

  useEffect(() => {
    if (!shareUrl && typeof window !== "undefined") {
      setResolvedShareUrl(`${window.location.origin}/u/${portfolio.slug}`);
    } else if (shareUrl) {
      setResolvedShareUrl(shareUrl);
    }
  }, [shareUrl, portfolio.slug]);

  const activeTemplate: PortfolioTemplateId =
    templateOverride ?? portfolio.templateId ?? "basic";
  const activeAccent: PortfolioAccentColor =
    accentOverride ?? portfolio.accentColor ?? "orange";
  const activeFont: PortfolioFontFamily =
    fontOverride ?? portfolio.fontFamily ?? "sans";

  const style = resolvePortfolioStyle(activeTheme, activeAccent, activeFont);
  const { surface, fontClass } = style;
  const isLight = surface.isLight;

  const hiddenSet = useMemo(
    () => new Set(hiddenSections.map((s) => s.toLowerCase())),
    [hiddenSections],
  );
  const showSection = (key: string) => !hiddenSet.has(key.toLowerCase());

  const safeProfileImage = !imgFailed
    ? getSafeExternalUrl(portfolio.profileImage)
    : null;
  const safeResumeUrl = getSafeExternalUrl(portfolio.resumeLink?.url);
  const displayName = portfolio.name?.trim() || null;
  const wordmark = displayName || portfolio.headline || "Portfolio";

  const templateProps: FullTemplateProps = {
    portfolio,
    style,
    safeProfileImage,
    safeResumeUrl,
    onImageError: () => setImgFailed(true),
    showSection,
  };

  const renderTemplate = () => {
    switch (activeTemplate) {
      case "profile-card":
        return <ProfileCardTemplate {...templateProps} />;
      case "product-cards":
        return <ProductCardsTemplate {...templateProps} />;
      case "leaderboard":
        return <LeaderboardTemplate {...templateProps} />;
      case "carousel":
        return <CarouselTemplate {...templateProps} />;
      case "editorial":
        return <EditorialTemplate {...templateProps} />;
      case "bento":
        return <BentoTemplate {...templateProps} />;
      case "boutique":
        return <BoutiqueTemplate {...templateProps} />;
      case "basic":
      default:
        return <BasicTemplate {...templateProps} />;
    }
  };

  const showAboutNav = Boolean(portfolio.about) && showSection("about");
  const showProjectsNav =
    portfolio.projects.length > 0 && showSection("projects");
  const showContactNav =
    Boolean(portfolio.contactEmail || portfolio.contactPhone) &&
    showSection("contact");

  return (
    <div
      id="top"
      className={cn(
        embeddedPreview ? "min-h-[520px] pb-12" : "min-h-screen pb-28",
        "transition-colors duration-200",
        surface.bg,
        fontClass,
      )}
    >
      {previewMode && !embeddedPreview && (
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
              <span className="text-[10px] uppercase tracking-wider opacity-80">
                Template: {activeTemplate}
              </span>
              {hiddenSections.length > 0 && (
                <span className="inline-flex items-center gap-1 opacity-90">
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                  Hidden: {hiddenSections.slice(0, 3).join(", ")}
                  {hiddenSections.length > 3
                    ? ` +${hiddenSections.length - 3}`
                    : ""}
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
                <ArrowLeft className="h-3 w-3" /> Back to Editor
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 text-xs"
              >
                <Link href="/profile">
                  <ArrowLeft className="h-3 w-3" /> Back to Editor
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Minimal top header */}
      <header
        className={cn(
          embeddedPreview ? "relative" : "sticky top-0 z-30",
          "border-b backdrop-blur-md",
          surface.border,
          surface.headerBg,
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
                  : "border-white/15 bg-white/[0.08] text-white",
              )}
            >
              {getInitials(wordmark) || "M"}
            </span>
            <span className="truncate">{wordmark}</span>
          </a>

          <div className="flex items-center gap-2">
            {showProjectsNav && !embeddedPreview && (
              <a
                href="#projects"
                className={cn(
                  "hidden sm:inline-block text-xs hover:opacity-100",
                  surface.subtle,
                )}
              >
                Work
              </a>
            )}
            {showContactNav && !embeddedPreview && (
              <a
                href="#contact"
                className={cn(
                  "hidden sm:inline-block text-xs hover:opacity-100 ml-2",
                  surface.subtle,
                )}
              >
                Contact
              </a>
            )}
            {!embeddedPreview && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  setActiveTheme((prev) =>
                    prev === "paper" ? "navy" : "paper",
                  )
                }
                aria-label={
                  isLight ? "Switch to dark theme" : "Switch to light theme"
                }
                className="h-8 w-8 rounded-lg"
              >
                {isLight ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4" />
                )}
              </Button>
            )}
            {isPublished && !embeddedPreview && (
              <SharePortfolioMenu
                profileUrl={resolvedShareUrl}
                displayName={displayName}
                variant="outline"
                size="sm"
                className={cn(
                  "h-8 rounded-lg text-xs",
                  isLight
                    ? "border-zinc-300 bg-white text-zinc-800"
                    : "border-white/15 bg-white/[0.06] text-white",
                )}
              />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 sm:px-8">{renderTemplate()}</main>

      <footer className={cn("border-t py-8", surface.border)}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 text-xs sm:px-8">
          <span className={surface.muted}>{displayName || "Portfolio"}</span>
          <div className="flex items-center gap-4">
            <Link href="/" className={cn("hover:underline", surface.muted)}>
              Built with Mitraa
            </Link>
            {!embeddedPreview && (
              <a
                href="#top"
                className={cn("inline-flex items-center gap-1", surface.muted)}
              >
                Top <ArrowUp className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </footer>

      {!embeddedPreview && (
        <nav
          aria-label="Quick portfolio actions"
          className={cn(
            "fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border px-2 py-1.5 shadow-2xl backdrop-blur-xl",
            surface.dock,
          )}
        >
          <div className="flex items-center gap-1 text-xs font-medium">
            <a
              href="#top"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors",
                surface.dockHover,
              )}
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Top</span>
            </a>
            {showAboutNav && (
              <a
                href="#about"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors",
                  surface.dockHover,
                )}
              >
                <UserRound className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">About</span>
              </a>
            )}
            {showProjectsNav && (
              <a
                href="#projects"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors",
                  surface.dockHover,
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Projects</span>
              </a>
            )}
            {safeResumeUrl && (
              <a
                href={safeResumeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors",
                  surface.dockHover,
                )}
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Resume</span>
              </a>
            )}
            {showContactNav && (
              <a
                href="#contact"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold transition-colors",
                  style.accent.solidBtn,
                )}
              >
                <Mail className="h-3.5 w-3.5" />
                Contact
              </a>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
