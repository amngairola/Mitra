"use client";

import { JOB_STATUS_VALUES, type JobDTO, type JobStatus } from "@applyflow/shared";
import { Building2, ExternalLink, History, Mail, MapPin, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import {
  JOB_STATUS_LABELS,
  JobEmailStatusBadge,
  JobStatusBadge,
} from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatRelativeDate } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

interface JobCardProps {
  job: JobDTO;
  onStatusChange: (id: string, status: JobStatus) => void;
  onDeleteRequest: (job: JobDTO) => void;
  onViewEmailHistory?: (job: JobDTO) => void;
}

export function JobCard({
  job,
  onStatusChange,
  onDeleteRequest,
  onViewEmailHistory,
}: JobCardProps) {
  return (
    <Card className="flex flex-col justify-between p-5 transition-colors hover:border-[#363640]">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Link
              href={`/jobs/${job.id}`}
              className="block truncate text-base font-semibold text-foreground hover:text-primary transition-colors"
            >
              {job.role}
            </Link>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 text-zinc-300">
                <Building2 className="h-3.5 w-3.5 text-zinc-500" />
                {job.company}
              </span>
              {job.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-zinc-500" />
                  {job.location}
                </span>
              )}
            </div>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Job actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/jobs/${job.id}`}>View details</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/jobs/${job.id}?edit=1`}>Edit job</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/emails?jobId=${encodeURIComponent(job.id)}`}>
                  <Mail className="h-3.5 w-3.5" />
                  Write application email
                </Link>
              </DropdownMenuItem>
              {onViewEmailHistory && (
                <DropdownMenuItem onClick={() => onViewEmailHistory(job)}>
                  <History className="h-3.5 w-3.5" />
                  View email history
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {JOB_STATUS_VALUES.map((status) => (
                <DropdownMenuItem key={status} onClick={() => onStatusChange(job.id, status)}>
                  Mark as {JOB_STATUS_LABELS[status]}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-400 focus:text-red-300"
                onClick={() => onDeleteRequest(job)}
              >
                Delete job
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <JobStatusBadge status={job.status} />
          <JobEmailStatusBadge status={job.emailStatus} />
          {job.employmentType && <Badge variant="outline">{job.employmentType}</Badge>}
          {job.experienceLevel && <Badge variant="outline">{job.experienceLevel}</Badge>}
          {job.salaryRange && <Badge variant="secondary">{job.salaryRange}</Badge>}
        </div>

        <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">
          {job.description}
        </p>
      </div>

      <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3.5">
        <span className="text-[11px] text-zinc-500">
          Added {formatRelativeDate(job.createdAt)}
        </span>
        <div className="flex items-center gap-1.5">
          {getSafeExternalUrl(job.jobUrl) && (
            <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
              <a
                href={getSafeExternalUrl(job.jobUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open job posting"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
            <Link href={`/emails?jobId=${encodeURIComponent(job.id)}`}>
              <Mail className="h-3 w-3" />
              Create Email
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
            <Link href={`/jobs/${job.id}`}>Details</Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}
