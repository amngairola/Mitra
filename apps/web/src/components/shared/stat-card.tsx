import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string | number;
  helperText?: string;
  icon: LucideIcon;
  accent?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  helperText,
  icon: Icon,
  accent = false,
  className,
}: StatCardProps) {
  return (
    <Card
      className={cn(
        "p-5 transition-colors hover:border-[#34343c]",
        accent && "border-primary/30 bg-gradient-to-br from-card to-[#1c1510]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </p>
          <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
            {value}
          </p>
          {helperText && <p className="text-xs text-zinc-400">{helperText}</p>}
        </div>
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border",
            accent
              ? "border-primary/35 bg-primary/15 text-primary"
              : "border-border bg-secondary text-zinc-300",
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </Card>
  );
}
