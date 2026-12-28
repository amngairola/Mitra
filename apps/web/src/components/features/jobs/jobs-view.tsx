"use client";

import { JOB_STATUS_VALUES, type JobDTO, type JobStatus } from "@applyflow/shared";
import { Briefcase, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { JobCard } from "@/components/features/jobs/job-card";
import { JobEmailHistoryDialog } from "@/components/features/jobs/job-email-history-dialog";
import { JobFiltersBar, type JobsFilterState } from "@/components/features/jobs/job-filters";
import { JobTable } from "@/components/features/jobs/job-table";
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDeleteJob, useJobs, useUpdateJobStatus } from "@/hooks/use-jobs";
import { ApiClientError } from "@/lib/api-client";

const AddJobDialog = dynamic(
  () => import("@/components/features/jobs/add-job-dialog").then((m) => m.AddJobDialog),
  { ssr: false },
);

const PAGE_LIMIT = 9;

export function JobsView() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status")?.toUpperCase() as JobStatus | undefined;
  const validInitialStatus =
    initialStatus && JOB_STATUS_VALUES.includes(initialStatus) ? initialStatus : "ALL";

  const [filters, setFilters] = useState<JobsFilterState>({
    search: "",
    status: validInitialStatus,
    sort: "newest",
  });
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [dialogOpen, setDialogOpen] = useState(searchParams.get("add") === "1");
  const [jobToDelete, setJobToDelete] = useState<JobDTO | null>(null);
  const [historyJob, setHistoryJob] = useState<JobDTO | null>(null);

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      setDialogOpen(true);
    }
  }, [searchParams]);

  const trimmedSearch = filters.search.trim();
  const debouncedSearch = useDebouncedValue(trimmedSearch, 350);
  const isDebouncing = trimmedSearch !== debouncedSearch;

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const jobsQuery = useJobs({
    page,
    limit: PAGE_LIMIT,
    search: debouncedSearch || undefined,
    status: filters.status === "ALL" ? undefined : filters.status,
    sort: filters.sort,
  });

  const updateStatus = useUpdateJobStatus();
  const deleteJob = useDeleteJob();

  const jobs = jobsQuery.data?.jobs ?? [];
  const pagination = jobsQuery.data?.pagination ?? {
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  };

  const handleFiltersChange = (next: JobsFilterState) => {
    const nonSearchChanged = next.status !== filters.status || next.sort !== filters.sort;
    setFilters(next);
    if (nonSearchChanged) {
      setPage(1);
    }
  };

  const handleStatusChange = (id: string, status: JobStatus) => {
    updateStatus.mutate(
      { id, status },
      {
        onSuccess: () => toast.success("Job status updated."),
        onError: (err) =>
          toast.error(err instanceof ApiClientError ? err.message : "Failed to update status."),
      },
    );
  };

  const handleConfirmDelete = () => {
    if (!jobToDelete) return;
    deleteJob.mutate(jobToDelete.id, {
      onSuccess: () => {
        toast.success("Job deleted.");
        setJobToDelete(null);
      },
      onError: (err) =>
        toast.error(err instanceof ApiClientError ? err.message : "Failed to delete job."),
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Save opportunities from pasted descriptions, screenshots, or public job URLs and track every status."
        actions={
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Job
          </Button>
        }
      />

      <JobFiltersBar
        filters={filters}
        onChange={handleFiltersChange}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        totalMatching={pagination.total}
        isSearching={isDebouncing || (jobsQuery.isFetching && !jobsQuery.isLoading)}
      />

      {jobsQuery.isError ? (
        <ErrorState
          description={
            jobsQuery.error instanceof ApiClientError
              ? jobsQuery.error.message
              : "Could not load jobs from the server."
          }
          onRetry={() => void jobsQuery.refetch()}
        />
      ) : jobsQuery.isLoading ? (
        <ListSkeleton rows={4} />
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No jobs found"
          description={
            filters.search || filters.status !== "ALL"
              ? "Try clearing your search or status filter."
              : "Add your first job opportunity from a description, screenshot, or URL."
          }
          action={
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Job
            </Button>
          }
        />
      ) : (
        <>
          {viewMode === "cards" ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {jobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  onStatusChange={handleStatusChange}
                  onDeleteRequest={setJobToDelete}
                  onViewEmailHistory={setHistoryJob}
                />
              ))}
            </div>
          ) : (
            <JobTable
              jobs={jobs}
              onStatusChange={handleStatusChange}
              onDeleteRequest={setJobToDelete}
            />
          )}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-xs">
              <span className="text-muted-foreground">
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {dialogOpen && <AddJobDialog open={dialogOpen} onOpenChange={setDialogOpen} />}

      <ConfirmDeleteDialog
        open={Boolean(jobToDelete)}
        onOpenChange={(open) => !open && setJobToDelete(null)}
        title="Delete job?"
        description={`This will permanently remove "${jobToDelete?.role ?? ""}" at ${jobToDelete?.company ?? ""}.`}
        isDeleting={deleteJob.isPending}
        onConfirm={handleConfirmDelete}
      />

      <JobEmailHistoryDialog
        job={historyJob}
        open={Boolean(historyJob)}
        onOpenChange={(open) => !open && setHistoryJob(null)}
      />
    </div>
  );
}
