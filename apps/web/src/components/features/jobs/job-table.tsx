"use client";

import { JOB_STATUS_VALUES, type JobDTO, type JobStatus } from "@applyflow/shared";
import { ExternalLink, Trash2 } from "lucide-react";
import Link from "next/link";
import { JOB_STATUS_LABELS } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatRelativeDate } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

interface JobTableProps {
  jobs: JobDTO[];
  onStatusChange: (id: string, status: JobStatus) => void;
  onDeleteRequest: (job: JobDTO) => void;
}

export function JobTable({ jobs, onStatusChange, onDeleteRequest }: JobTableProps) {
  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Role & Company</TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Compensation</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Added</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {jobs.map((job) => (
            <TableRow key={job.id}>
              <TableCell>
                <div className="space-y-0.5">
                  <Link
                    href={`/jobs/${job.id}`}
                    className="font-medium text-foreground hover:text-primary transition-colors"
                  >
                    {job.role}
                  </Link>
                  <p className="text-xs text-muted-foreground">{job.company}</p>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-300">{job.location ?? "—"}</span>
                  {job.employmentType && (
                    <Badge variant="outline" className="w-fit text-[10px] py-0">
                      {job.employmentType}
                    </Badge>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-xs text-zinc-300 whitespace-nowrap">
                {job.salaryRange ?? "—"}
              </TableCell>
              <TableCell>
                <Select
                  value={job.status}
                  onValueChange={(value) => onStatusChange(job.id, value as JobStatus)}
                >
                  <SelectTrigger className="h-8 w-[150px] text-xs" aria-label={`Status for ${job.role}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {JOB_STATUS_VALUES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {JOB_STATUS_LABELS[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell className="text-xs text-zinc-400 whitespace-nowrap">
                {formatRelativeDate(job.createdAt)}
              </TableCell>
              <TableCell className="text-right">
                <div className="inline-flex items-center justify-end gap-1">
                  {getSafeExternalUrl(job.jobUrl) && (
                    <Button variant="ghost" size="icon" className="h-8 w-8" asChild>
                      <a
                        href={getSafeExternalUrl(job.jobUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open external URL"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-400 hover:text-red-400"
                    onClick={() => onDeleteRequest(job)}
                    aria-label={`Delete ${job.role}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
