"use client";

import type { EmailProvider, OutreachAction, OutreachTone } from "@applyflow/shared";
import { Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  mapOutreachToneToTemplateTone,
  OUTREACH_TONE_OPTIONS,
  REFINEMENT_ACTIONS,
} from "@/lib/outreach-config";
import { cn } from "@/lib/utils";

export { mapOutreachToneToTemplateTone, OUTREACH_TONE_OPTIONS, REFINEMENT_ACTIONS };

export function OutreachToneSelector({
  value,
  onChange,
  compact = false,
}: {
  value: OutreachTone;
  onChange: (tone: OutreachTone) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid gap-2",
        compact ? "grid-cols-1" : "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
      )}
      role="radiogroup"
      aria-label="Writing tone"
    >
      {OUTREACH_TONE_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-left transition-all cursor-pointer",
              active
                ? "border-primary/60 bg-primary/12 text-foreground shadow-sm"
                : "border-border bg-muted/35 text-foreground/85 hover:border-border/80 hover:bg-secondary/60",
            )}
          >
            <p className={cn("text-xs font-medium leading-tight", active && "text-primary")}>
              {option.label}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground leading-snug">
              {option.description}
            </p>
          </button>
        );
      })}
    </div>
  );
}

export function EmailProviderBadge({ provider }: { provider: EmailProvider | null }) {
  if (!provider) return null;
  if (provider === "qwen") {
    return (
      <Badge
        variant="secondary"
        className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium"
      >
        <Sparkles className="mr-1 h-2.5 w-2.5" />
        Qwen3 generated
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200 text-[10px] font-medium"
    >
      <Sparkles className="mr-1 h-2.5 w-2.5" />
      Gemini fallback generated
    </Badge>
  );
}

export function RefinementActionBar({
  channel,
  disabled,
  activeAction,
  hasBody,
  hasSubject,
  onRefine,
}: {
  channel: "email" | "linkedin";
  disabled: boolean;
  activeAction: OutreachAction | null;
  hasBody: boolean;
  hasSubject: boolean;
  onRefine: (action: Exclude<OutreachAction, "generate">) => void;
}) {
  const actions = REFINEMENT_ACTIONS.filter((item) =>
    channel === "linkedin" ? !item.emailOnly : true,
  );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[11px] font-medium text-muted-foreground">Refine draft:</span>
      {actions.map((item) => {
        const isItemDisabled =
          disabled ||
          (item.action === "improve_subject" ? !hasBody && !hasSubject : !hasBody);
        const isLoading = disabled && activeAction === item.action;
        return (
          <Button
            key={item.action}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            disabled={isItemDisabled}
            onClick={() => onRefine(item.action)}
          >
            {isLoading && <Loader2 className="h-3 w-3 motion-safe:animate-spin" />}
            {item.label}
          </Button>
        );
      })}
    </div>
  );
}
