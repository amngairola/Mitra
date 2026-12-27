"use client";

import { ArrowLeft, ExternalLink, Eye, Globe2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PublicPortfolioView } from "@/components/portfolio/public-portfolio-view";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { Button } from "@/components/ui/button";
import { usePublicProfilePreview } from "@/hooks/use-public-profile";
import { ApiClientError } from "@/lib/api-client";

export default function ProfilePreviewPage() {
  const previewQuery = usePublicProfilePreview();
  const [viewMode, setViewMode] = useState<"owner" | "public">("owner");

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
        </div>

        {isPublished && (
          <Button asChild variant="outline" size="sm">
            <Link
              href={`/u/${encodeURIComponent(portfolio.slug)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Live URL
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </Button>
        )}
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
        <div className="overflow-hidden rounded-2xl border border-border">
          <PublicPortfolioView
            portfolio={portfolio}
            isPublished={isPublished}
            previewMode={viewMode === "owner"}
            hiddenSections={hiddenSections}
          />
        </div>
      )}
    </div>
  );
}
