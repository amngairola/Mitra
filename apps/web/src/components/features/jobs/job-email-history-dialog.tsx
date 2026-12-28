"use client";

import type { JobDTO } from "@applyflow/shared";
import { useQuery } from "@tanstack/react-query";
import { FileEdit, Loader2, Mail, Send } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatRelativeDate } from "@/lib/format";
import { gmailService } from "@/services/gmail.service";

interface JobEmailHistoryDialogProps {
  job: JobDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function JobEmailHistoryDialog({
  job,
  open,
  onOpenChange,
}: JobEmailHistoryDialogProps) {
  const logsQuery = useQuery({
    queryKey: ["gmail", "logs", { jobId: job?.id ?? "" }],
    queryFn: ({ signal }) => gmailService.listLogs(job?.id, signal),
    enabled: Boolean(open && job?.id),
    staleTime: 30_000,
  });

  const logs = logsQuery.data ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            Email History
          </DialogTitle>
          <DialogDescription>
            {job ? `${job.role} at ${job.company}` : "Linked email activity"}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-80 space-y-2.5 overflow-y-auto py-2">
          {logsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Loading email history…
            </div>
          ) : logs.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No email drafts or sent emails recorded for this job yet.
            </p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="rounded-lg border border-border bg-[#111114] p-3 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={log.action === "SENT" ? "success" : "warning"}>
                    {log.action === "SENT" ? (
                      <Send className="h-3 w-3" />
                    ) : (
                      <FileEdit className="h-3 w-3" />
                    )}
                    {log.action === "SENT" ? "Sent" : "Draft"}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {formatRelativeDate(log.createdAt)}
                  </span>
                </div>
                <p className="font-medium text-foreground">{log.subject}</p>
                <p className="text-muted-foreground">To: {log.recipientEmail}</p>
                {log.cc && log.cc.length > 0 && (
                  <p className="text-[11px] text-zinc-400">CC: {log.cc.join(", ")}</p>
                )}
              </div>
            ))
          )}
        </div>

        <DialogFooter>
          {job && (
            <Button asChild size="sm">
              <Link href={`/emails?jobId=${encodeURIComponent(job.id)}`}>
                Write Application Email
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
