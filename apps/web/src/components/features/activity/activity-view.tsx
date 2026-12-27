"use client";

import {
  Activity,
  BookmarkPlus,
  FileEdit,
  FileText,
  Send,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useActivity } from "@/hooks/use-activity";
import { ApiClientError } from "@/lib/api-client";
import { formatRelativeDate, formatShortDate } from "@/lib/format";
import { ACTIVITY_TYPE_OPTIONS, type ActivityType } from "@/types";

const ACTIVITY_META: Record<
  ActivityType,
  { icon: LucideIcon; label: string; colorClass: string }
> = {
  job_saved: {
    icon: BookmarkPlus,
    label: "Saved Job",
    colorClass: "text-orange-300 bg-orange-500/12 border-orange-500/25",
  },
  referral_added: {
    icon: UserPlus,
    label: "Referral Added",
    colorClass: "text-orange-300 bg-orange-500/12 border-orange-500/25",
  },
  draft_saved: {
    icon: FileEdit,
    label: "Gmail Draft",
    colorClass: "text-sky-300 bg-sky-500/12 border-sky-500/25",
  },
  email_sent: {
    icon: Send,
    label: "Sent Email",
    colorClass: "text-emerald-300 bg-emerald-500/12 border-emerald-500/25",
  },
  resume_uploaded: {
    icon: FileText,
    label: "Resume",
    colorClass: "text-violet-300 bg-violet-500/12 border-violet-500/25",
  },
};

export function ActivityView() {
  const [selectedType, setSelectedType] = useState<ActivityType | "all">("all");
  const activityQuery = useActivity();

  const filtered = useMemo(() => {
    const items = activityQuery.data ?? [];
    if (selectedType === "all") return items;
    return items.filter((item) => item.type === selectedType);
  }, [activityQuery.data, selectedType]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recent Activity"
        description="Timeline of your saved jobs, referral contacts, Gmail activity, and resume uploads."
      />

      <div className="flex flex-wrap gap-2">
        {ACTIVITY_TYPE_OPTIONS.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={selectedType === option.value ? "default" : "outline"}
            onClick={() => setSelectedType(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {activityQuery.isError ? (
        <ErrorState
          description={
            activityQuery.error instanceof ApiClientError
              ? activityQuery.error.message
              : "Could not load recent activity from the server."
          }
          onRetry={() => void activityQuery.refetch()}
        />
      ) : activityQuery.isLoading ? (
        <ListSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Activity}
          title={selectedType === "all" ? "No activity yet" : "No matching activity"}
          description={
            selectedType === "all"
              ? "Save a job, add a referral contact, upload your resume, or send an email through Gmail to see your activity here."
              : "No events recorded in this category yet."
          }
        />
      ) : (
        <Card>
          <CardContent className="divide-y divide-border/70 p-0">
            {filtered.map((item) => {
              const meta = ACTIVITY_META[item.type];
              const Icon = meta.icon;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.colorClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{item.title}</p>
                        <Badge variant="outline" className="text-[10px] py-0">
                          {meta.label}
                        </Badge>
                        {item.company && (
                          <Badge variant="secondary" className="text-[10px] py-0">
                            {item.company}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {item.description}
                      </p>
                      {item.href && (
                        <Link
                          href={item.href}
                          className="inline-block pt-0.5 text-xs font-medium text-primary hover:underline"
                        >
                          View details →
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="pl-12 sm:pl-0 sm:text-right shrink-0">
                    <p className="text-xs text-zinc-300">{formatRelativeDate(item.createdAt)}</p>
                    <p className="text-[11px] text-zinc-500">{formatShortDate(item.createdAt)}</p>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
