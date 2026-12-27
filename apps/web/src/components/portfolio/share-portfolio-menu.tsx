"use client";

import { Check, Copy, ExternalLink, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { buildPortfolioShareUrls } from "@/lib/portfolio-utils";

interface SharePortfolioMenuProps {
  profileUrl: string;
  displayName?: string | null;
  variant?: "outline" | "ghost" | "default";
  size?: "sm" | "default";
  className?: string;
}

export function SharePortfolioMenu({
  profileUrl,
  displayName,
  variant = "outline",
  size = "sm",
  className,
}: SharePortfolioMenuProps) {
  const { copiedKey, copy } = useCopyToClipboard();
  const [fallbackUrl, setFallbackUrl] = useState("");

  useEffect(() => {
    if (!profileUrl && typeof window !== "undefined") {
      setFallbackUrl(window.location.href);
    }
  }, [profileUrl]);

  const resolvedUrl = profileUrl || fallbackUrl;
  const shareUrls = buildPortfolioShareUrls(resolvedUrl, displayName);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant={variant} size={size} className={className}>
          <Share2 className="h-3.5 w-3.5" />
          Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem
          onClick={() => {
            void copy(resolvedUrl, "share-link", "Portfolio link copied");
          }}
        >
          {copiedKey === "share-link" ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          Copy Link
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={shareUrls.linkedin} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
            Share on LinkedIn
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={shareUrls.whatsapp} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
            Share on WhatsApp
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
