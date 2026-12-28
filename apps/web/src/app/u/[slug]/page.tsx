import type { PublicPortfolioDTO } from "@applyflow/shared";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { PublicPortfolioView } from "@/components/portfolio/public-portfolio-view";
import { getBackendBaseUrl } from "@/lib/cookie-proxy";
import { buildPortfolioMetadataModel, resolveCanonicalOrigin } from "@/lib/portfolio-utils";

export const dynamic = "force-dynamic";

type PublicLookupResult =
  | { kind: "ok"; portfolio: PublicPortfolioDTO }
  | { kind: "redirect"; redirectTo: string }
  | { kind: "not_found" };

const fetchPublicPortfolio = cache(async (slug: string): Promise<PublicLookupResult> => {
  let backendBaseUrl: string;
  try {
    backendBaseUrl = getBackendBaseUrl();
  } catch {
    return { kind: "not_found" };
  }

  let response: Response;
  try {
    response = await fetch(
      `${backendBaseUrl}/api/public-profile/${encodeURIComponent(slug.toLowerCase())}`,
      {
        cache: "no-store",
        headers: { accept: "application/json" },
      },
    );
  } catch {
    return { kind: "not_found" };
  }

  if (response.status === 404 || !response.ok) {
    return { kind: "not_found" };
  }

  let data: {
    portfolio?: PublicPortfolioDTO;
    redirectTo?: string;
  };
  try {
    data = (await response.json()) as {
      portfolio?: PublicPortfolioDTO;
      redirectTo?: string;
    };
  } catch {
    return { kind: "not_found" };
  }

  if (data.redirectTo) {
    return { kind: "redirect", redirectTo: data.redirectTo };
  }
  if (data.portfolio) {
    return { kind: "ok", portfolio: data.portfolio };
  }
  return { kind: "not_found" };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await fetchPublicPortfolio(slug);

  if (result.kind !== "ok") {
    return {
      title: "Portfolio unavailable",
      robots: { index: false, follow: false },
    };
  }

  const model = buildPortfolioMetadataModel(result.portfolio, resolveCanonicalOrigin());

  return {
    title: {
      absolute: model.title,
    },
    description: model.description,
    robots: model.robots,
    alternates: model.canonicalUrl ? { canonical: model.canonicalUrl } : undefined,
    openGraph: {
      type: "profile",
      title: model.title,
      description: model.description,
      url: model.canonicalUrl,
      images: model.imageUrl ? [{ url: model.imageUrl }] : undefined,
    },
    twitter: {
      card: model.imageUrl ? "summary_large_image" : "summary",
      title: model.title,
      description: model.description,
      images: model.imageUrl ? [model.imageUrl] : undefined,
    },
  };
}

export default async function PublicPortfolioPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await fetchPublicPortfolio(slug);

  if (result.kind === "redirect") {
    redirect(`/u/${encodeURIComponent(result.redirectTo)}`);
  }
  if (result.kind !== "ok") {
    notFound();
  }

  const canonicalOrigin = resolveCanonicalOrigin();
  const shareUrl = canonicalOrigin
    ? `${canonicalOrigin}/u/${encodeURIComponent(result.portfolio.slug)}`
    : undefined;

  const p = result.portfolio;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    ...(p.name ? { name: p.name } : {}),
    ...(p.headline ? { jobTitle: p.headline } : {}),
    ...(p.about ? { description: p.about.slice(0, 300) } : {}),
    ...(shareUrl ? { url: shareUrl } : {}),
    ...(p.profileImage ? { image: p.profileImage } : {}),
    ...(p.links.length > 0 ? { sameAs: p.links.map((l) => l.url) } : {}),
  };
  const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, "\\u003c");

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd }}
      />
      <PublicPortfolioView
        portfolio={result.portfolio}
        shareUrl={shareUrl}
        isPublished
        previewMode={false}
      />
    </>
  );
}
