"use client";

import {
  portfolioAccentColorSchema,
  portfolioFontFamilySchema,
  portfolioTemplateIdSchema,
  portfolioThemeSchema,
  PORTFOLIO_ACCENT_COLORS,
  PORTFOLIO_FONTS,
  PORTFOLIO_TEMPLATES,
  PORTFOLIO_THEMES,
  type PortfolioAccentColor,
  type PortfolioFontFamily,
  type PortfolioTemplateId,
  type PortfolioTheme,
} from "@applyflow/shared";
import { ArrowLeft, ExternalLink, Eye, Globe2, Monitor, Smartphone, Tablet } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PublicPortfolioView } from "@/components/portfolio/public-portfolio-view";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { Button } from "@/components/ui/button";
import { usePublicProfilePreview } from "@/hooks/use-public-profile";
import { ApiClientError } from "@/lib/api-client";

function ProfilePreviewInner() {
  const searchParams = useSearchParams();
  const previewQuery = usePublicProfilePreview();
  const [viewMode, setViewMode] = useState<"owner" | "public">("owner");
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");

  const templateParam = portfolioTemplateIdSchema.safeParse(searchParams.get("template"));
  const themeParam = portfolioThemeSchema.safeParse(searchParams.get("theme"));
  const accentParam = portfolioAccentColorSchema.safeParse(searchParams.get("accent"));
  const fontParam = portfolioFontFamilySchema.safeParse(searchParams.get("font"));

  const [selectedTemplate, setSelectedTemplate] = useState<PortfolioTemplateId | undefined>(
    templateParam.success ? templateParam.data : undefined,
  );
  const [selectedTheme, setSelectedTheme] = useState<PortfolioTheme | undefined>(
    themeParam.success ? themeParam.data : undefined,
  );
  const [selectedAccent, setSelectedAccent] = useState<PortfolioAccentColor | undefined>(
    accentParam.success ? accentParam.data : undefined,
  );
  const [selectedFont, setSelectedFont] = useState<PortfolioFontFamily | undefined>(
    fontParam.success ? fontParam.data : undefined,
  );

  if (previewQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl py-8">
        <ListSkeleton rows={4} />
      </div>
    );
  }

  if (previewQuery.isError || !previewQuery.data) {
    return (
      <ErrorState
        description={
          previewQuery.error instanceof ApiClientError
            ? previewQuery.error.message
            : "Could not load your public portfolio preview."
        }
        onRetry={() => void previewQuery.refetch()}
      />
    );
  }

  const { isPublished, portfolio, hiddenSections } = previewQuery.data;
  const activeTemplate = selectedTemplate ?? portfolio.templateId ?? "basic";
  const activeTheme = selectedTheme ?? portfolio.theme ?? "navy";
  const activeAccent = selectedAccent ?? portfolio.accentColor ?? "orange";
  const activeFont = selectedFont ?? portfolio.fontFamily ?? "sans";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/profile">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Profile
            </Link>
          </Button>
          <div className="flex items-center rounded-lg border border-border bg-[#111114] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("owner")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === "owner"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview as owner
            </button>
            <button
              type="button"
              onClick={() => setViewMode("public")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === "public"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              View public version
            </button>
          </div>

          <div className="hidden sm:flex items-center rounded-lg border border-border bg-[#111114] p-0.5">
            <button
              type="button"
              onClick={() => setDevice("desktop")}
              aria-label="Desktop preview"
              className={`rounded-md p-1.5 ${device === "desktop" ? "bg-secondary text-white" : "text-muted-foreground"}`}
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDevice("tablet")}
              aria-label="Tablet preview"
              className={`rounded-md p-1.5 ${device === "tablet" ? "bg-secondary text-white" : "text-muted-foreground"}`}
            >
              <Tablet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDevice("mobile")}
              aria-label="Mobile preview"
              className={`rounded-md p-1.5 ${device === "mobile" ? "bg-secondary text-white" : "text-muted-foreground"}`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Preview template"
            value={activeTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value as PortfolioTemplateId)}
            className="h-8 rounded-md border border-border bg-[#111114] px-2.5 text-xs text-foreground"
          >
            {PORTFOLIO_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name} ({tpl.tier === "FREE" ? "Free" : tpl.tier === "PRO" ? "Pro" : "Business"})
              </option>
            ))}
          </select>
          <select
            aria-label="Preview theme"
            value={activeTheme}
            onChange={(e) => setSelectedTheme(e.target.value as PortfolioTheme)}
            className="h-8 rounded-md border border-border bg-[#111114] px-2 text-xs text-foreground"
          >
            {PORTFOLIO_THEMES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <select
            aria-label="Preview accent color"
            value={activeAccent}
            onChange={(e) => setSelectedAccent(e.target.value as PortfolioAccentColor)}
            className="h-8 rounded-md border border-border bg-[#111114] px-2 text-xs text-foreground"
          >
            {PORTFOLIO_ACCENT_COLORS.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <select
            aria-label="Preview typography"
            value={activeFont}
            onChange={(e) => setSelectedFont(e.target.value as PortfolioFontFamily)}
            className="h-8 rounded-md border border-border bg-[#111114] px-2 text-xs text-foreground"
          >
            {PORTFOLIO_FONTS.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>
          {isPublished && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/u/${encodeURIComponent(portfolio.slug)}`} target="_blank" rel="noopener noreferrer">
                Open Live URL
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>

      {viewMode === "public" && !isPublished ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-20 text-center space-y-3">
          <Globe2 className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="text-lg font-semibold">Portfolio is not published yet</h2>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            Public visitors currently see a 404 page at{" "}
            <span className="font-mono text-zinc-200">/u/{portfolio.slug}</span>. Switch back to
            owner preview or publish it from Career Profile.
          </p>
        </div>
      ) : (
        <div
          className={`mx-auto overflow-hidden rounded-2xl border border-border transition-all ${
            device === "mobile"
              ? "max-w-[400px]"
              : device === "tablet"
                ? "max-w-[768px]"
                : "w-full"
          }`}
        >
          <PublicPortfolioView
            portfolio={portfolio}
            isPublished={isPublished}
            previewMode={viewMode === "owner"}
            hiddenSections={hiddenSections}
            templateOverride={activeTemplate}
            themeOverride={activeTheme}
            accentOverride={activeAccent}
            fontOverride={activeFont}
          />
        </div>
      )}
    </div>
  );
}

export default function ProfilePreviewPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <ProfilePreviewInner />
    </Suspense>
  );
}
