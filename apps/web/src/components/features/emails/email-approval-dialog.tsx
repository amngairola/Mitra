"use client";

import { Loader2, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface EmailApprovalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  senderEmail?: string | null;
  recipientEmail: string;
  subject: string;
  body: string;
  isSubmitting?: boolean;
  onConfirm: () => void;
}

export function EmailApprovalDialog({
  open,
  onOpenChange,
  senderEmail,
  recipientEmail,
  subject,
  body,
  isSubmitting = false,
  onConfirm,
}: EmailApprovalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-2 text-primary mb-1">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Approval Required
            </span>
          </div>
          <DialogTitle>Confirm Sending Email via Gmail</DialogTitle>
          <DialogDescription>
            Review the sender, recipient, subject, and message body carefully. ApplyFlow never sends
            emails without your explicit approval.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-xl border border-border bg-[#101013] p-4 text-sm">
          {senderEmail && (
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">From</p>
              <p className="font-medium text-foreground">{senderEmail}</p>
            </div>
          )}
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">To</p>
            <p className="font-medium text-foreground">{recipientEmail}</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Subject</p>
            <p className="font-medium text-foreground">{subject}</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">Body</p>
            <div className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg border border-border/70 bg-card p-3 text-xs text-zinc-200 leading-relaxed">
              {body}
            </div>
          </div>
        </div>

        <Alert variant="info">
          <AlertDescription>
            Confirming will immediately send this email through your connected Gmail account via the
            Gmail API.
          </AlertDescription>
        </Alert>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Go Back &amp; Edit
          </Button>
          <Button type="button" onClick={onConfirm} disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting ? "Sending…" : "Confirm & Send Email"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
