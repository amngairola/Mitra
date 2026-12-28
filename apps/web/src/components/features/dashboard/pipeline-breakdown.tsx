"use client";

import { JOB_STATUS_VALUES, type JobStatus } from "@applyflow/shared";
import Link from "next/link";
import { JOB_STATUS_LABELS } from "@/components/shared/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const BAR_COLORS: Record<JobStatus, string> = {
  SAVED: "bg-zinc-500",
  READY_TO_APPLY: "bg-orange-500",
  APPLIED: "bg-sky-500",
  INTERVIEW: "bg-amber-400",
  OFFER: "bg-emerald-500",
  REJECTED: "bg-red-500",
  WITHDRAWN: "bg-slate-500",
  ARCHIVED: "bg-zinc-700",
};

interface PipelineBreakdownProps {
  statusCounts: Record<JobStatus, number>;
  totalJobs: number;
}

export function PipelineBreakdown({ statusCounts, totalJobs }: PipelineBreakdownProps) {
  const total = Math.max(totalJobs, 1);

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
        <div className="min-w-0 space-y-1">
          <CardTitle>Application Pipeline</CardTitle>
          <CardDescription>Distribution across all tracked job statuses</CardDescription>
        </div>
        <Link
          href="/jobs"
          className="shrink-0 whitespace-nowrap text-xs font-medium text-primary hover:underline"
        >
          View all jobs →
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#101013] border border-border">
          {JOB_STATUS_VALUES.map((status) => {
            const count = statusCounts[status] ?? 0;
            if (!count) return null;
            return (
              <div
                key={status}
                className={BAR_COLORS[status]}
                style={{ width: `${(count / total) * 100}%` }}
                title={`${JOB_STATUS_LABELS[status]}: ${count}`}
              />
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {JOB_STATUS_VALUES.map((status) => {
            const count = statusCounts[status] ?? 0;
            return (
              <Link
                key={status}
                href={`/jobs?status=${status}`}
                className="rounded-lg border border-border bg-[#111114] px-3 py-2.5 transition-colors hover:border-[#34343e] hover:bg-secondary/70"
              >
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${BAR_COLORS[status]}`} />
                  <span className="truncate text-[11px] text-muted-foreground">
                    {JOB_STATUS_LABELS[status]}
                  </span>
                </div>
                <p className="mt-1.5 text-lg font-semibold text-foreground tabular-nums">{count}</p>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
