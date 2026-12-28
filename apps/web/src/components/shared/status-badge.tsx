import type { JobEmailStatus, JobStatus as ApiJobStatus } from "@applyflow/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const JOB_STATUS_LABELS: Record<ApiJobStatus, string> = {
  SAVED: "Not Applied",
  READY_TO_APPLY: "Ready to Apply",
  APPLIED: "Applied",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
  ARCHIVED: "Archived",
};

const API_JOB_STATUS_CONFIG: Record<
  ApiJobStatus,
  { label: string; className: string; dotClassName: string }
> = {
  SAVED: {
    label: "Not Applied",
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
  WITHDRAWN: {
    label: "Withdrawn",
    className: "border-slate-600/50 bg-slate-800/70 text-slate-300",
    dotClassName: "bg-slate-400",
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
  status: ApiJobStatus;
  className?: string;
}) {
  const config = API_JOB_STATUS_CONFIG[status] ?? API_JOB_STATUS_CONFIG.SAVED;
  return (
    <Badge className={cn(config.className, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", config.dotClassName)} />
      {config.label}
    </Badge>
  );
}

const EMAIL_STATUS_CONFIG: Record<
  JobEmailStatus,
  { label: string; variant: "outline" | "warning" | "success" }
> = {
  NOT_SENT: { label: "Email: Not sent", variant: "outline" },
  DRAFT: { label: "Email: Draft", variant: "warning" },
  SENT: { label: "Email: Sent", variant: "success" },
};

export function JobEmailStatusBadge({
  status,
  className,
}: {
  status?: JobEmailStatus;
  className?: string;
}) {
  const resolved = EMAIL_STATUS_CONFIG[status ?? "NOT_SENT"];
  return (
    <Badge variant={resolved.variant} className={cn("text-[10px]", className)}>
      {resolved.label}
    </Badge>
  );
}
