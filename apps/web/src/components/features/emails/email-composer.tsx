"use client";

import type {
  EmailProvider,
  GenerateOutreachResponse,
  OutreachAction,
  OutreachAlternativeDTO,
  OutreachPurpose,
  OutreachTone,
} from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileEdit,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ContactDiscoveryPanel } from "@/components/features/emails/contact-discovery-panel";
import { EmailApprovalDialog } from "@/components/features/emails/email-approval-dialog";
import {
  EmailProviderBadge,
  mapOutreachToneToTemplateTone,
  OutreachToneSelector,
  RefinementActionBar,
} from "@/components/features/emails/outreach-controls";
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
import { useGenerateOutreach } from "@/hooks/use-outreach";
import { useProfile } from "@/hooks/use-profile";
import { ApiClientError } from "@/lib/api-client";
import { buildApplicationEmailTemplate } from "@/lib/email-templates";
import { formatRelativeDate } from "@/lib/format";
import { emailComposerSchema, type EmailComposerFormValues } from "@/lib/schemas/email.schema";
import { getSafeExternalUrl } from "@/lib/utils";
import type { EmailTone } from "@/types";

const COMPOSER_DRAFT_STORAGE_KEY = "applyflow_composer_draft";

const PURPOSE_OPTIONS: ReadonlyArray<{ value: OutreachPurpose; label: string }> = [
  { value: "startup_cold_email", label: "Startup cold outreach" },
  { value: "job_application", label: "Direct job application" },
  { value: "recruiter_outreach", label: "Recruiter outreach" },
  { value: "founder_outreach", label: "Founder outreach" },
  { value: "referral", label: "Referral request" },
  { value: "follow_up_application", label: "Follow-up after application" },
  { value: "follow_up_assessment", label: "Follow-up after assessment" },
  { value: "general", label: "General professional email" },
];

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
  const generateOutreach = useGenerateOutreach();
  const { copiedKey, copy } = useCopyToClipboard();

  const [selectedJobId, setSelectedJobId] = useState<string>(jobIdFromQuery ?? "");
  const [purpose, setPurpose] = useState<OutreachPurpose>("startup_cold_email");
  const [outreachTone, setOutreachTone] = useState<OutreachTone>("professional_direct");
  const [companyOverride, setCompanyOverride] = useState("");
  const [roleOverride, setRoleOverride] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [ccInput, setCcInput] = useState("");
  const [bccInput, setBccInput] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [customInstruction, setCustomInstruction] = useState("");
  const [generatedMeta, setGeneratedMeta] = useState<GenerateOutreachResponse["contextSummary"] | null>(null);
  const [generatedProvider, setGeneratedProvider] = useState<EmailProvider | null>(null);
  const [generatedWarnings, setGeneratedWarnings] = useState<string[]>([]);
  const [generatedOmittedFacts, setGeneratedOmittedFacts] = useState<string[]>([]);
  const [activeAction, setActiveAction] = useState<OutreachAction | null>(null);
  const [alternatives, setAlternatives] = useState<OutreachAlternativeDTO[]>([]);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    label: string;
    run: () => void;
  } | null>(null);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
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

  const lastSyncedJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedJob) return;
    if (lastSyncedJobIdRef.current === selectedJob.id) return;
    lastSyncedJobIdRef.current = selectedJob.id;
    setCompanyOverride(selectedJob.company);
    setRoleOverride(selectedJob.role);
  }, [selectedJob]);

  const handleOutreachToneChange = (nextTone: OutreachTone) => {
    setOutreachTone(nextTone);
    const mapped: EmailTone = mapOutreachToneToTemplateTone(nextTone);
    setValue("tone", mapped);
  };

  const applyDraftOverwrite = (label: string, run: () => void) => {
    if (hasManualEdits && (currentBody.trim() || currentSubject.trim())) {
      setPendingOverwrite({ label, run });
      return;
    }
    setPendingOverwrite(null);
    run();
  };

  const handleLoadTemplate = () => {
    const templateTone = mapOutreachToneToTemplateTone(outreachTone);
    const regenerated = buildApplicationEmailTemplate({
      tone: templateTone,
      company: companyOverride.trim() || selectedJob?.company || "your target company",
      jobTitle: roleOverride.trim() || selectedJob?.role || "the open role",
      candidateName,
    });
    setValue("subject", regenerated.subject, { shouldValidate: true });
    setValue("body", regenerated.body, { shouldValidate: true });
    setGeneratedProvider(null);
    setGeneratedWarnings([]);
    setGeneratedOmittedFacts([]);
    setHasManualEdits(false);
    setPendingOverwrite(null);
    toast.info(`Loaded ${templateTone} starter template.`);
  };

  const runGenerateOrRefine = async (action: OutreachAction) => {
    const targetCompany = (companyOverride.trim() || selectedJob?.company || "").trim();
    const isRefinement = action !== "generate";
    const isGeneralReady =
      purpose === "general" && Boolean(recipientName.trim() || customInstruction.trim());

    if (!isRefinement && !selectedJob && !targetCompany && !isGeneralReady) {
      setAiFeedback(
        purpose === "general"
          ? "Add a recipient name, company, or custom focus before generating."
          : "Select a saved job or enter a target company name before generating.",
      );
      return;
    }
    setAiFeedback(null);
    setPendingOverwrite(null);
    setActiveAction(action);
    try {
      const result = await generateOutreach.mutateAsync({
        channel: "email",
        purpose,
        tone: outreachTone,
        action,
        jobId: selectedJob?.id ?? null,
        companyName: targetCompany || undefined,
        roleTitle: roleOverride.trim() || selectedJob?.role || undefined,
        recipientName: recipientName.trim() || undefined,
        customInstruction: customInstruction.trim() || undefined,
        ...(isRefinement
          ? {
              existingSubject: currentSubject.trim() || undefined,
              existingBody: currentBody.trim() || undefined,
            }
          : {}),
      });

      setAlternatives(result.alternatives);
      setGeneratedMeta(result.contextSummary);
      setGeneratedProvider(result.provider);
      setGeneratedWarnings(result.warnings ?? []);
      setGeneratedOmittedFacts(result.omittedFacts ?? []);
      const first = result.alternatives[0];
      if (first) {
        setSelectedAltId(first.id);
        setValue("subject", first.subject ?? "", { shouldValidate: true });
        if (action !== "improve_subject") {
          setValue("body", first.body, { shouldValidate: true });
        }
        setHasManualEdits(false);
      }
      toast.success(
        action === "generate"
          ? `Generated ${result.alternatives.length} personalized email alternatives.`
          : `Updated draft (${action.replace(/_/g, " ")}).`,
      );
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to generate personalized emails right now. You can still edit manually or use a starter template.";
      setAiFeedback(message);
      toast.error(message);
    } finally {
      setActiveAction(null);
    }
  };

  const handleGenerate = () => {
    if (alternatives.length > 0) {
      applyDraftOverwrite("Regenerating will replace your current edits.", () => {
        void runGenerateOrRefine("generate");
      });
      return;
    }
    void runGenerateOrRefine("generate");
  };

  const selectAlternative = (alt: OutreachAlternativeDTO) => {
    if (alt.id === selectedAltId) return;
    applyDraftOverwrite("Switching alternatives will replace your current edits.", () => {
      setSelectedAltId(alt.id);
      setValue("subject", alt.subject ?? "", { shouldValidate: true });
      setValue("body", alt.body, { shouldValidate: true });
      setHasManualEdits(false);
    });
  };

  const parseEmailList = (raw: string): string[] =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));

  const onSaveGmailDraft = handleSubmit(async (values) => {
    if (!isGmailConnected) {
      toast.error("Connect your Gmail account from Settings before saving a Gmail draft.");
      return;
    }
    setDeliveryFeedback(null);
    const cc = parseEmailList(ccInput);
    const bcc = parseEmailList(bccInput);
    try {
      const result = await createGmailDraft.mutateAsync({
        to: values.recipientEmail,
        ...(cc.length > 0 ? { cc } : {}),
        ...(bcc.length > 0 ? { bcc } : {}),
        ...(selectedJobId ? { jobId: selectedJobId } : {}),
        subject: values.subject,
        body: values.body,
      });
      setDeliveryFeedback({
        variant: "success",
        title: "Draft saved to Gmail",
        message: `Draft saved in ${result.gmailEmail}.`,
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
    const cc = parseEmailList(ccInput);
    const bcc = parseEmailList(bccInput);
    try {
      const result = await sendGmailEmail.mutateAsync({
        to: pendingSendValues.recipientEmail,
        ...(cc.length > 0 ? { cc } : {}),
        ...(bcc.length > 0 ? { bcc } : {}),
        ...(selectedJobId ? { jobId: selectedJobId } : {}),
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
  const isGenerating = generateOutreach.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email Composer"
        description="Generate personalized startup, founder, or application emails grounded in your Career Profile, then review and send via Gmail."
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
                  Select an outreach type and job, generate 3 tailored styles, edit freely, and
                  approve before sending.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleLoadTemplate}>
                  Template
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleGenerate()}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : alternatives.length > 0 ? (
                    <RefreshCw className="h-3.5 w-3.5" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {alternatives.length > 0 ? "Regenerate" : "Generate Alternatives"}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {aiFeedback && (
              <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <AlertDescription>{aiFeedback}</AlertDescription>
              </Alert>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Outreach type</Label>
                <Select value={purpose} onValueChange={(v) => setPurpose(v as OutreachPurpose)}>
                  <SelectTrigger aria-label="Outreach type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PURPOSE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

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
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="composer-company">Target company</Label>
                <Input
                  id="composer-company"
                  value={companyOverride}
                  onChange={(e) => setCompanyOverride(e.target.value)}
                  placeholder="e.g., Linear"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="composer-role">Role</Label>
                <Input
                  id="composer-role"
                  value={roleOverride}
                  onChange={(e) => setRoleOverride(e.target.value)}
                  placeholder="e.g., Full-Stack Engineer"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="composer-recipient-name">Recipient name</Label>
                <Input
                  id="composer-recipient-name"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-instruction">Custom focus (optional)</Label>
              <Input
                id="composer-instruction"
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                placeholder="e.g., Focus on backend API work and product ownership"
                maxLength={500}
              />
            </div>

            {pendingOverwrite && (
              <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                  <AlertDescription className="text-amber-100">
                    {pendingOverwrite.label}
                  </AlertDescription>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setPendingOverwrite(null)}
                    >
                      Keep editing
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        const fn = pendingOverwrite.run;
                        setPendingOverwrite(null);
                        fn();
                      }}
                    >
                      Replace edits
                    </Button>
                  </div>
                </div>
              </Alert>
            )}

            {alternatives.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Generated alternatives</Label>
                  <EmailProviderBadge provider={generatedProvider} />
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {alternatives.map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => selectAlternative(alt)}
                      className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                        selectedAltId === alt.id
                          ? "border-primary bg-primary/10"
                          : "border-border bg-[#111114] hover:border-zinc-600"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold text-foreground">{alt.label}</span>
                        <Badge variant="secondary" className="text-[10px] py-0 tabular-nums">
                          {alt.wordCount}w
                        </Badge>
                      </div>
                      {alt.subject && (
                        <p className="truncate text-[11px] font-medium text-zinc-300 mb-1">
                          {alt.subject}
                        </p>
                      )}
                      <p className="line-clamp-3 text-[11px] text-muted-foreground leading-relaxed">
                        {alt.body}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {generatedMeta && (
              <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-3 text-xs">
                {generatedMeta.usedProjects.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground">Projects used:</span>
                    {generatedMeta.usedProjects.map((name) => (
                      <Badge key={name} variant="secondary" className="text-[10px]">
                        {name}
                      </Badge>
                    ))}
                  </div>
                )}

                {generatedMeta.selectedLinks.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-muted-foreground">Selected links:</span>
                    <div className="flex flex-wrap gap-2">
                      {generatedMeta.selectedLinks.map((lnk) => {
                        const safe = getSafeExternalUrl(lnk.url);
                        return safe ? (
                          <a
                            key={lnk.url}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] text-primary hover:underline"
                          >
                            {lnk.label}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : null;
                      })}
                    </div>
                  </div>
                )}

                {generatedMeta.relevanceMap.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-muted-foreground">Requirement matching:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {generatedMeta.relevanceMap.map((item) => (
                        <Badge
                          key={item.requirement}
                          variant={item.evidence ? "success" : "outline"}
                          className="text-[10px]"
                        >
                          {item.requirement}
                          {item.evidence ? ` → ${item.evidence}` : " (not in profile)"}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {generatedWarnings.length > 0 && (
                  <div className="space-y-0.5 border-t border-border/70 pt-2 text-[11px] text-amber-200/90">
                    <p className="font-medium text-amber-200">Quality checks:</p>
                    {generatedWarnings.slice(0, 3).map((warning) => (
                      <p key={warning}>• {warning}</p>
                    ))}
                  </div>
                )}

                {generatedOmittedFacts.length > 0 && (
                  <div className="space-y-0.5 border-t border-border/70 pt-2 text-[11px] text-zinc-400">
                    <p className="font-medium text-zinc-300">Omitted unverified or optional items:</p>
                    {generatedOmittedFacts.slice(0, 2).map((fact) => (
                      <p key={fact}>• {fact}</p>
                    ))}
                  </div>
                )}

                {generatedMeta.missingProfileHints.length > 0 && (
                  <div className="space-y-0.5 border-t border-border/70 pt-2 text-[11px] text-zinc-400">
                    <p className="font-medium text-zinc-300">To make drafts stronger:</p>
                    {generatedMeta.missingProfileHints.slice(0, 2).map((hint) => (
                      <p key={hint}>• {hint}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="composer-recipient">Recipient email *</Label>
                <button
                  type="button"
                  onClick={() => setShowCcBcc((prev) => !prev)}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  {showCcBcc ? "Hide CC / BCC" : "+ Add CC / BCC"}
                </button>
              </div>
              <Input
                id="composer-recipient"
                type="email"
                placeholder="hiring@company.com"
                {...register("recipientEmail")}
              />
              <FormFieldError message={errors.recipientEmail?.message} />
              {showCcBcc && (
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="composer-cc" className="text-xs text-muted-foreground">
                      CC (comma-separated)
                    </Label>
                    <Input
                      id="composer-cc"
                      value={ccInput}
                      onChange={(e) => setCcInput(e.target.value)}
                      placeholder="recruiter@company.com"
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="composer-bcc" className="text-xs text-muted-foreground">
                      BCC (comma-separated)
                    </Label>
                    <Input
                      id="composer-bcc"
                      value={bccInput}
                      onChange={(e) => setBccInput(e.target.value)}
                      placeholder="Optional"
                      className="text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Writing tone</Label>
              <OutreachToneSelector value={outreachTone} onChange={handleOutreachToneChange} />
            </div>

            <RefinementActionBar
              channel="email"
              disabled={isGenerating}
              activeAction={activeAction}
              hasBody={Boolean(currentBody.trim())}
              hasSubject={Boolean(currentSubject.trim())}
              onRefine={(action) => void runGenerateOrRefine(action)}
            />

            <div className="space-y-1.5">
              <Label htmlFor="composer-subject">Subject *</Label>
              <Input
                id="composer-subject"
                placeholder="e.g., Building full-stack systems — Role at Company"
                {...register("subject", {
                  onChange: () => setHasManualEdits(true),
                })}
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
                placeholder="Generate personalized alternatives or write your email here…"
                className="font-mono text-[13px] leading-relaxed"
                {...register("body", {
                  onChange: () => setHasManualEdits(true),
                })}
              />
              <FormFieldError message={errors.body?.message} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Explicit confirmation is required before sending. Links are used instead of
                automatic resume attachments.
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

        <div className="space-y-6 h-fit">
          <ContactDiscoveryPanel
            company={companyOverride.trim() || selectedJob?.company || ""}
            jobId={selectedJobId || undefined}
            jobUrl={selectedJob?.jobUrl ?? null}
            onSelectRecipient={(email, mode) => {
              if (mode === "to") {
                setValue("recipientEmail", email, { shouldValidate: true });
                toast.success(`Set recipient to ${email}`);
              } else {
                setShowCcBcc(true);
                setCcInput((prev) => {
                  const list = prev
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (list.includes(email)) return prev;
                  return [...list, email].join(", ");
                });
                toast.success(`Added ${email} to CC`);
              }
            }}
          />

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
