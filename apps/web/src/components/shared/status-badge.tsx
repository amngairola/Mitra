import type { JobStatus as ApiJobStatus } from "@applyflow/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { JobStatus as LegacyJobStatus } from "@/types";

export const JOB_STATUS_LABELS: Record<ApiJobStatus, string> = {
  SAVED: "Saved",
  READY_TO_APPLY: "Ready to Apply",
  APPLIED: "Applied",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
};

const API_JOB_STATUS_CONFIG: Record<
  ApiJobStatus,
  { label: string; className: string; dotClassName: string }
> = {
  SAVED: {
    label: "Saved",
    className: "border-zinc-600/40 bg-zinc-800/70 text-zinc-200",
    dotClassName: "bg-zinc-400",
  },
  READY_TO_APPLY: {
    label: "Ready to Apply",
    className: "border-orange-500/35 bg-orange-500/15 text-orange-300",
    dotClassName: "bg-orange-400",
  },
  APPLIED: {
    label: "Applied",
    className: "border-sky-500/35 bg-sky-500/15 text-sky-300",
    dotClassName: "bg-sky-400",
  },
  INTERVIEW: {
    label: "Interview",
    className: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    dotClassName: "bg-amber-400",
  },
  OFFER: {
    label: "Offer",
    className: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    dotClassName: "bg-emerald-400",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-red-500/35 bg-red-500/15 text-red-300",
    dotClassName: "bg-red-400",
  },
  ARCHIVED: {
    label: "Archived",
    className: "border-zinc-700/60 bg-zinc-900 text-zinc-400",
    dotClassName: "bg-zinc-500",
  },
};

export function JobStatusBadge({
  status,
  className,
}: {
  status: ApiJobStatus | LegacyJobStatus;
  className?: string;
}) {
  const normalized = status.toUpperCase() as ApiJobStatus;
  const config = API_JOB_STATUS_CONFIG[normalized] ?? API_JOB_STATUS_CONFIG.SAVED;
  return (
    <Badge className={cn(config.className, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", config.dotClassName)} />
      {config.label}
    </Badge>
  );
}
