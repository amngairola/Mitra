"use client";

import { JOB_STATUS_VALUES, type JobStatus } from "@applyflow/shared";
import { Briefcase, Plus, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { DashboardMetrics } from "@/components/features/dashboard/pipeline-metrics";
import { PipelineBreakdown } from "@/components/features/dashboard/pipeline-breakdown";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton, StatGridSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { JobStatusBadge } from "@/components/shared/status-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useJobs } from "@/hooks/use-jobs";
import { useReferrals } from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";
import { formatRelativeDate, getInitials } from "@/lib/format";

const EMPTY_STATUS_COUNTS = JOB_STATUS_VALUES.reduce(
  (acc, status) => {
    acc[status] = 0;
    return acc;
  },
  {} as Record<JobStatus, number>,
);

export function DashboardView() {
  const jobsQuery = useJobs({ page: 1, limit: 5, sort: "newest" });
  const referralsQuery = useReferrals({ page: 1, limit: 5 });

  const isLoading = jobsQuery.isLoading || referralsQuery.isLoading;
  const isError = jobsQuery.isError || referralsQuery.isError;

  const recentJobs = jobsQuery.data?.jobs ?? [];
  const totalJobs = jobsQuery.data?.pagination.total ?? 0;
  const statusCounts = jobsQuery.data?.statusCounts ?? EMPTY_STATUS_COUNTS;

  const recentReferrals = referralsQuery.data?.referrals ?? [];
  const totalReferrals = referralsQuery.data?.pagination.total ?? 0;
  const referralCompaniesCount = referralsQuery.data?.companies.length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Track your saved job opportunities, application statuses, and referral contacts from one workspace."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/referrals">
                <UserPlus className="h-4 w-4 text-primary" />
                Referrals
              </Link>
            </Button>
            <Button asChild>
              <Link href="/jobs?add=1">
                <Plus className="h-4 w-4" />
                Add Job
              </Link>
            </Button>
          </>
        }
      />

      {isError ? (
        <ErrorState
          description={
            jobsQuery.error instanceof ApiClientError
              ? jobsQuery.error.message
              : referralsQuery.error instanceof ApiClientError
                ? referralsQuery.error.message
                : "Could not load dashboard data from the backend API."
          }
          onRetry={() => {
            void jobsQuery.refetch();
            void referralsQuery.refetch();
          }}
        />
      ) : isLoading ? (
        <div className="space-y-6">
          <StatGridSkeleton />
          <div className="grid gap-6 lg:grid-cols-2">
            <ListSkeleton rows={4} />
            <ListSkeleton rows={4} />
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <DashboardMetrics
            statusCounts={statusCounts}
            totalJobs={totalJobs}
            totalReferrals={totalReferrals}
            referralCompaniesCount={referralCompaniesCount}
          />

          <PipelineBreakdown statusCounts={statusCounts} totalJobs={totalJobs} />

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="flex min-w-0 flex-col overflow-hidden">
              <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
                <div className="min-w-0 space-y-1">
                  <CardTitle>Recently Added Jobs</CardTitle>
                  <CardDescription>Latest opportunities saved to your pipeline</CardDescription>
                </div>
                <Link
                  href="/jobs"
                  className="shrink-0 whitespace-nowrap text-xs font-medium text-primary hover:underline"
                >
                  View all →
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {recentJobs.length === 0 ? (
                  <EmptyState
                    icon={Briefcase}
                    title="No jobs yet"
                    description="Add a job from pasted text, a screenshot, or a public URL."
                    action={
                      <Button size="sm" asChild>
                        <Link href="/jobs?add=1">Add Job</Link>
                      </Button>
                    }
                  />
                ) : (
                  recentJobs.map((job) => (
                    <Link
                      key={job.id}
                      href={`/jobs/${job.id}`}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border/70 bg-[#111114] p-3 transition-colors hover:border-[#34343c]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium text-foreground">{job.role}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {job.company}
                          {job.location ? ` · ${job.location}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <JobStatusBadge status={job.status} />
                        <span className="text-[11px] text-zinc-500">
                          {formatRelativeDate(job.createdAt)}
                        </span>
                      </div>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="flex min-w-0 flex-col overflow-hidden">
              <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
                <div className="min-w-0 space-y-1">
                  <CardTitle>Recently Added Referrals</CardTitle>
                  <CardDescription>Newest contacts in your personal referral book</CardDescription>
                </div>
                <Link
                  href="/referrals"
                  className="shrink-0 whitespace-nowrap text-xs font-medium text-primary hover:underline"
                >
                  View all →
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {recentReferrals.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No referral contacts yet"
                    description="Save contacts manually, from pasted text, or from screenshots."
                    action={
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/referrals">Add Contact</Link>
                      </Button>
                    }
                  />
                ) : (
                  recentReferrals.map((contact) => (
                    <Link
                      key={contact.id}
                      href={`/referrals/${contact.id}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-[#111114] p-3 transition-colors hover:border-[#34343c]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback className="text-xs">
                            {getInitials(contact.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-sm font-medium text-foreground">
                            {contact.name}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {contact.designation || "Role not specified"}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant="default" className="text-[10px]">
                          {contact.company}
                        </Badge>
                        <span className="text-[11px] text-zinc-500">
                          {formatRelativeDate(contact.createdAt)}
                        </span>
                      </div>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
