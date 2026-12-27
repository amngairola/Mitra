"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { EmailApprovalDialog } from "@/components/features/emails/email-approval-dialog";
import { ToneSelector } from "@/components/features/emails/tone-selector";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FormFieldError } from "@/components/shared/form-field-error";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import {
  useCreateGmailDraft,
  useGmailLogs,
  useGmailStatus,
  useSendGmailEmail,
} from "@/hooks/use-gmail";
import { useJobs } from "@/hooks/use-jobs";
import { useProfile } from "@/hooks/use-profile";
import { ApiClientError } from "@/lib/api-client";
import { buildApplicationEmailTemplate } from "@/lib/email-templates";
import { formatRelativeDate } from "@/lib/format";
import { emailComposerSchema, type EmailComposerFormValues } from "@/lib/schemas/email.schema";
import type { EmailTone } from "@/types";

const COMPOSER_DRAFT_STORAGE_KEY = "applyflow_composer_draft";

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `send-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function EmailComposerView() {
  const searchParams = useSearchParams();
  const jobIdFromQuery = searchParams.get("jobId");

  const jobsQuery = useJobs();
  const gmailLogsQuery = useGmailLogs();
  const profileQuery = useProfile();
  const gmailStatusQuery = useGmailStatus();
  const createGmailDraft = useCreateGmailDraft();
  const sendGmailEmail = useSendGmailEmail();
  const { copiedKey, copy } = useCopyToClipboard();

  const [selectedJobId, setSelectedJobId] = useState<string>(jobIdFromQuery ?? "");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [pendingSendValues, setPendingSendValues] = useState<EmailComposerFormValues | null>(null);
  const [deliveryFeedback, setDeliveryFeedback] = useState<{
    variant: "success" | "destructive";
    title: string;
    message: string;
  } | null>(null);
  const sendKeyRef = useRef<string>(createIdempotencyKey());
  const restoredDraftRef = useRef(false);

  const jobs = jobsQuery.data?.jobs ?? [];
  const selectedJob = jobs.find((job) => job.id === selectedJobId);
  const candidateName = profileQuery.data?.user.name ?? "";
  const isGmailConnected = Boolean(gmailStatusQuery.data?.connected);
  const gmailEmail = gmailStatusQuery.data?.gmailEmail ?? null;

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<EmailComposerFormValues>({
    resolver: zodResolver(emailComposerSchema),
    defaultValues: {
      recipientEmail: "",
      subject: "",
      body: "",
      tone: "professional",
    },
  });

  const tone = watch("tone");
  const currentRecipient = watch("recipientEmail");
  const currentBody = watch("body");
  const currentSubject = watch("subject");

  useEffect(() => {
    if (restoredDraftRef.current || typeof window === "undefined") return;
    restoredDraftRef.current = true;
    try {
      const savedRaw = window.sessionStorage.getItem(COMPOSER_DRAFT_STORAGE_KEY);
      if (!savedRaw) return;
      const saved = JSON.parse(savedRaw) as Partial<EmailComposerFormValues>;
      if (saved.recipientEmail) setValue("recipientEmail", saved.recipientEmail);
      if (saved.subject) setValue("subject", saved.subject);
      if (saved.body) setValue("body", saved.body);
      if (saved.tone) setValue("tone", saved.tone);
    } catch {
      // Ignore malformed session draft
    }
  }, [setValue]);

  const persistComposerDraft = () => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        COMPOSER_DRAFT_STORAGE_KEY,
        JSON.stringify({
          recipientEmail: currentRecipient,
          subject: currentSubject,
          body: currentBody,
          tone,
        }),
      );
    } catch {
      // Ignore storage quota issues
    }
  };

  useEffect(() => {
    if (!selectedJob) return;
    const generated = buildApplicationEmailTemplate({
      tone,
      company: selectedJob.company,
      jobTitle: selectedJob.role,
      candidateName,
    });
    setValue("subject", generated.subject, { shouldValidate: true });
    setValue("body", generated.body, { shouldValidate: true });
  }, [selectedJob, tone, candidateName, setValue]);

  const handleToneChange = (nextTone: EmailTone) => {
    setValue("tone", nextTone);
    if (!selectedJob && !currentSubject && !currentBody) return;
    const regenerated = buildApplicationEmailTemplate({
      tone: nextTone,
      company: selectedJob?.company ?? "your target company",
      jobTitle: selectedJob?.role ?? "the open role",
      candidateName,
    });
    setValue("subject", regenerated.subject, { shouldValidate: true });
    setValue("body", regenerated.body, { shouldValidate: true });
  };

  const handleRegenerate = () => {
    const regenerated = buildApplicationEmailTemplate({
      tone,
      company: selectedJob?.company ?? "your target company",
      jobTitle: selectedJob?.role ?? "the open role",
      candidateName,
    });
    setValue("subject", regenerated.subject, { shouldValidate: true });
    setValue("body", regenerated.body, { shouldValidate: true });
    toast.info(`Loaded ${tone} starter template.`);
  };

  const onSaveGmailDraft = handleSubmit(async (values) => {
    if (!isGmailConnected) {
      toast.error("Connect your Gmail account from Settings before saving a Gmail draft.");
      return;
    }
    setDeliveryFeedback(null);
    try {
      const result = await createGmailDraft.mutateAsync({
        to: values.recipientEmail,
        subject: values.subject,
        body: values.body,
      });
      setDeliveryFeedback({
        variant: "success",
        title: "Draft saved to Gmail",
        message: `Saved draft in ${result.gmailEmail} (Draft ID: ${result.draftId}).`,
      });
      toast.success("Draft saved to Gmail.");
    } catch (error) {
      const message =
        error instanceof ApiClientError ? error.message : "Failed to save draft to Gmail.";
      setDeliveryFeedback({
        variant: "destructive",
        title: "Could not save Gmail draft",
        message,
      });
      toast.error(message);
      if (error instanceof ApiClientError && error.code === "GMAIL_RECONNECT_REQUIRED") {
        void gmailStatusQuery.refetch();
      }
    }
  });

  const onRequestSend = handleSubmit((values) => {
    if (!isGmailConnected) {
      toast.error("Connect your Gmail account from Settings before sending emails.");
      return;
    }
    sendKeyRef.current = createIdempotencyKey();
    setPendingSendValues(values);
    setApprovalOpen(true);
  });

  const onConfirmSend = async () => {
    if (!pendingSendValues) return;
    setDeliveryFeedback(null);
    try {
      const result = await sendGmailEmail.mutateAsync({
        to: pendingSendValues.recipientEmail,
        subject: pendingSendValues.subject,
        body: pendingSendValues.body,
        idempotencyKey: sendKeyRef.current,
      });
      setApprovalOpen(false);
      setPendingSendValues(null);
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(COMPOSER_DRAFT_STORAGE_KEY);
      }
      setDeliveryFeedback({
        variant: "success",
        title: "Email sent",
        message: `Sent from ${result.gmailEmail} to ${pendingSendValues.recipientEmail}.`,
      });
      toast.success("Email sent successfully.");
    } catch (error) {
      const message =
        error instanceof ApiClientError ? error.message : "Email could not be sent via Gmail.";
      setDeliveryFeedback({
        variant: "destructive",
        title: "Email sending failed",
        message,
      });
      toast.error(message);
      if (error instanceof ApiClientError && error.code === "GMAIL_RECONNECT_REQUIRED") {
        void gmailStatusQuery.refetch();
      }
    }
  };

  const gmailLogs = gmailLogsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email Composer"
        description="Compose application emails, save drafts to Gmail, and send approved emails from your connected Gmail account."
      />

      {gmailStatusQuery.isLoading ? (
        <Alert variant="info">
          <Loader2 className="h-4 w-4 animate-spin shrink-0 mt-0.5 text-primary" />
          <AlertDescription>Checking Gmail connection status…</AlertDescription>
        </Alert>
      ) : gmailStatusQuery.isError ? (
        <ErrorState
          description={
            gmailStatusQuery.error instanceof ApiClientError
              ? gmailStatusQuery.error.message
              : "Could not check Gmail connection status."
          }
          onRetry={() => void gmailStatusQuery.refetch()}
        />
      ) : isGmailConnected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              Connected to Gmail: <strong className="font-semibold">{gmailEmail}</strong>
            </span>
          </div>
          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
            <Link href="/settings">Manage</Link>
          </Button>
        </div>
      ) : (
        <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
          <Mail className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <AlertTitle className="text-amber-100">Gmail not connected</AlertTitle>
              <AlertDescription className="text-amber-200/90">
                Connect your Gmail account in Settings to save drafts and send emails.
              </AlertDescription>
            </div>
            <Button size="sm" asChild onClick={persistComposerDraft}>
              <Link href="/settings?returnTo=/emails">
                <Link2 className="h-3.5 w-3.5" />
                Connect Gmail
              </Link>
            </Button>
          </div>
        </Alert>
      )}

      {deliveryFeedback && (
        <Alert
          variant={deliveryFeedback.variant === "destructive" ? "destructive" : "default"}
          className={
            deliveryFeedback.variant === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
              : undefined
          }
        >
          {deliveryFeedback.variant === "destructive" ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
          )}
          <div>
            <AlertTitle>{deliveryFeedback.title}</AlertTitle>
            <AlertDescription>{deliveryFeedback.message}</AlertDescription>
          </div>
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Compose Message</CardTitle>
                <CardDescription>
                  Select a saved role to populate a starter template, edit freely, then save to
                  Gmail or send with approval.
                </CardDescription>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={handleRegenerate}>
                <RefreshCw className="h-3.5 w-3.5 text-primary" />
                Load Template
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Linked job (optional)</Label>
                <Select
                  value={selectedJobId || "none"}
                  onValueChange={(value) => setSelectedJobId(value === "none" ? "" : value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a saved job" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No linked job</SelectItem>
                    {jobs.map((job) => (
                      <SelectItem key={job.id} value={job.id}>
                        {job.company} — {job.role}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="composer-recipient">Recipient email *</Label>
                <Input
                  id="composer-recipient"
                  type="email"
                  placeholder="hiring@company.com"
                  {...register("recipientEmail")}
                />
                <FormFieldError message={errors.recipientEmail?.message} />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Writing style</Label>
              <ToneSelector value={tone} onChange={handleToneChange} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-subject">Subject *</Label>
              <Input
                id="composer-subject"
                placeholder="Application for Software Engineer"
                {...register("subject")}
              />
              <FormFieldError message={errors.subject?.message} />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="composer-body">Email body *</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => copy(`Subject: ${currentSubject}\n\n${currentBody}`, "email-body")}
                >
                  {copiedKey === "email-body" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "email-body" ? "Copied" : "Copy text"}
                </Button>
              </div>
              <Textarea
                id="composer-body"
                rows={11}
                placeholder="Write your email message here…"
                className="font-mono text-[13px] leading-relaxed"
                {...register("body")}
              />
              <FormFieldError message={errors.body?.message} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Explicit confirmation is required before sending through Gmail.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onSaveGmailDraft}
                  disabled={!isGmailConnected || createGmailDraft.isPending || sendGmailEmail.isPending}
                >
                  {createGmailDraft.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileEdit className="h-4 w-4" />
                  )}
                  Save as Gmail Draft
                </Button>
                <Button
                  type="button"
                  onClick={onRequestSend}
                  disabled={!isGmailConnected || sendGmailEmail.isPending || createGmailDraft.isPending}
                >
                  {sendGmailEmail.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Send Email
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Recent Gmail Activity</CardTitle>
            <CardDescription>Drafts and emails sent through your connected account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {gmailLogsQuery.isLoading ? (
              <ListSkeleton rows={3} />
            ) : gmailLogsQuery.isError ? (
              <ErrorState
                description={
                  gmailLogsQuery.error instanceof ApiClientError
                    ? gmailLogsQuery.error.message
                    : "Could not load Gmail history."
                }
                onRetry={() => void gmailLogsQuery.refetch()}
              />
            ) : gmailLogs.length === 0 ? (
              <EmptyState
                icon={Mail}
                title="No emails yet"
                description="Saved Gmail drafts and sent emails will appear here."
              />
            ) : (
              gmailLogs.map((log) => (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => {
                    setValue("recipientEmail", log.recipientEmail, { shouldValidate: true });
                    setValue("subject", log.subject, { shouldValidate: true });
                    toast.info("Loaded recipient and subject into composer.");
                  }}
                  className="w-full rounded-lg border border-border/80 bg-[#111114] p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-secondary/60 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      className={
                        log.action === "SENT"
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                          : "border-sky-500/30 bg-sky-500/15 text-sky-300"
                      }
                    >
                      {log.action === "SENT" ? "Sent" : "Gmail Draft"}
                    </Badge>
                    <span className="text-[11px] text-zinc-500">
                      {formatRelativeDate(log.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-sm font-medium text-foreground">{log.subject}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {log.recipientEmail}
                  </p>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <EmailApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        senderEmail={gmailEmail}
        recipientEmail={pendingSendValues?.recipientEmail ?? ""}
        subject={pendingSendValues?.subject ?? ""}
        body={pendingSendValues?.body ?? ""}
        isSubmitting={sendGmailEmail.isPending}
        onConfirm={onConfirmSend}
      />
    </div>
  );
}
