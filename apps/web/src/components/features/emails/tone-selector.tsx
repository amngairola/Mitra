"use client";

import { cn } from "@/lib/utils";
import { EMAIL_TONE_OPTIONS, type EmailTone } from "@/types";

interface ToneSelectorProps {
  value: EmailTone;
  onChange: (tone: EmailTone) => void;
}

export function ToneSelector({ value, onChange }: ToneSelectorProps) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Email style">
      {EMAIL_TONE_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer",
              active
                ? "border-primary/60 bg-primary/12 text-foreground shadow-sm"
                : "border-border bg-[#111114] text-zinc-300 hover:border-[#363640] hover:bg-secondary/60",
            )}
          >
            <p className={cn("text-sm font-medium", active && "text-orange-300")}>{option.label}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
              {option.description}
            </p>
          </button>
        );
      })}
    </div>
  );
}
