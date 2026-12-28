"use client";

import type {
  EmailOutreachMode,
  EmailProvider,
  LinkedInOutreachMode,
  OutreachAction,
  OutreachAlternativeDTO,
  OutreachTone,
} from "@applyflow/shared";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Link2,
  Linkedin,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmailApprovalDialog } from "@/components/features/emails/email-approval-dialog";
import {
  EmailProviderBadge,
  mapOutreachToneToTemplateTone,
  OutreachToneSelector,
  RefinementActionBar,
} from "@/components/features/emails/outreach-controls";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { useCreateGmailDraft, useGmailStatus, useSendGmailEmail } from "@/hooks/use-gmail";
import { useJobs } from "@/hooks/use-jobs";
import { useGenerateOutreach } from "@/hooks/use-outreach";
import { useProfile } from "@/hooks/use-profile";
import { useReferrals } from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";
import { buildLinkedInMessageTemplate, buildReferralEmailTemplate } from "@/lib/email-templates";
import { getInitials } from "@/lib/format";
import type { EmailTone } from "@/types";

const EMAIL_MODES: ReadonlyArray<{ value: EmailOutreachMode; label: string }> = [
  { value: "standard", label: "Standard referral request" },
  { value: "short", label: "Short referral request" },
  { value: "project_focused", label: "Project-focused" },
];

const LINKEDIN_MODES: ReadonlyArray<{ value: LinkedInOutreachMode; label: string }> = [
  { value: "connection", label: "Connection request" },
  { value: "message_after_connecting", label: "Message after connecting" },
  { value: "direct_referral", label: "Direct referral request" },
  { value: "follow_up_no_response", label: "Follow-up after no response" },
];

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `outreach-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function OutreachWorkspace() {
  const searchParams = useSearchParams();
  const referralsQuery = useReferrals();
  const jobsQuery = useJobs();
  const profileQuery = useProfile();
  const gmailStatusQuery = useGmailStatus();
  const createGmailDraft = useCreateGmailDraft();
  const sendGmailEmail = useSendGmailEmail();
  const generateOutreach = useGenerateOutreach();
  const { copiedKey, copy } = useCopyToClipboard();

  const contacts = referralsQuery.data?.referrals ?? [];
  const jobs = jobsQuery.data?.jobs ?? [];
  const candidateName = profileQuery.data?.user.name ?? "";
  const isGmailNeedsReconnect = Boolean(
    gmailStatusQuery.data?.connected && gmailStatusQuery.data?.needsReconnect,
  );
  const isGmailConnected = Boolean(gmailStatusQuery.data?.connected && !isGmailNeedsReconnect);
  const gmailEmail = gmailStatusQuery.data?.gmailEmail ?? null;

  const [selectedContactId, setSelectedContactId] = useState<string>(
    searchParams.get("contactId") ?? "",
  );
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"linkedin" | "email">("linkedin");
  const [outreachTone, setOutreachTone] = useState<OutreachTone>("friendly_conversational");
  const [tone, setTone] = useState<EmailTone>("friendly");
  const [emailMode, setEmailMode] = useState<EmailOutreachMode>("standard");
  const [linkedinMode, setLinkedinMode] = useState<LinkedInOutreachMode>("direct_referral");
  const [customInstruction, setCustomInstruction] = useState("");
  const [linkedinAlternatives, setLinkedinAlternatives] = useState<OutreachAlternativeDTO[]>([]);
  const [emailAlternatives, setEmailAlternatives] = useState<OutreachAlternativeDTO[]>([]);
  const [linkedinProvider, setLinkedinProvider] = useState<EmailProvider | null>(null);
  const [emailProvider, setEmailProvider] = useState<EmailProvider | null>(null);
  const [activeAction, setActiveAction] = useState<OutreachAction | null>(null);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    label: string;
    run: () => void;
  } | null>(null);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [linkedinText, setLinkedinText] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [deliveryFeedback, setDeliveryFeedback] = useState<{
    variant: "success" | "destructive";
    title: string;
    message: string;
    retryDraft?: boolean;
  } | null>(null);
  const sendKeyRef = useRef<string>(createIdempotencyKey());
  const draftKeyRef = useRef<{ signature: string; key: string }>({
    signature: "",
    key: createIdempotencyKey(),
  });

  useEffect(() => {
    if (!selectedContactId && contacts.length > 0 && contacts[0]) {
      setSelectedContactId(contacts[0].id);
    }
  }, [contacts, selectedContactId]);

  const selectedContact = contacts.find((c) => c.id === selectedContactId);
  const relatedJob =
    (selectedJobId ? jobs.find((j) => j.id === selectedJobId) : undefined) ??
    jobs.find(
      (j) =>
        selectedContact && j.company.toLowerCase() === selectedContact.company.toLowerCase(),
    );

  const lastDraftResetKeyRef = useRef<string | null>(null);
  const draftResetKey = selectedContact
    ? `${selectedContact.id}|${relatedJob?.id ?? ""}|${tone}|${candidateName}`
    : null;

  useEffect(() => {
    if (!selectedContact || !draftResetKey) return;
    if (lastDraftResetKeyRef.current === draftResetKey) return;
    lastDraftResetKeyRef.current = draftResetKey;
    setLinkedinAlternatives([]);
    setEmailAlternatives([]);
    setSelectedAltId(null);
    setAiFeedback(null);
    setLinkedinText(
      buildLinkedInMessageTemplate({
        contact: selectedContact,
        tone,
        jobTitle: relatedJob?.role,
        candidateName,
      }),
    );
    const draft = buildReferralEmailTemplate({
      contact: selectedContact,
      tone,
      jobTitle: relatedJob?.role,
      candidateName,
    });
    setEmailSubject(draft.subject);
    setEmailBody(draft.body);
  }, [draftResetKey, selectedContact, relatedJob?.role, tone, candidateName]);

  const loadStarterLinkedIn = () => {
    if (!selectedContact) return;
    setLinkedinText(
      buildLinkedInMessageTemplate({
        contact: selectedContact,
        tone,
        jobTitle: relatedJob?.role,
        candidateName,
      }),
    );
    toast.info(`Loaded ${tone} LinkedIn starter template.`);
  };

  const loadStarterEmail = () => {
    if (!selectedContact) return;
    const draft = buildReferralEmailTemplate({
      contact: selectedContact,
      tone,
      jobTitle: relatedJob?.role,
      candidateName,
    });
    setEmailSubject(draft.subject);
    setEmailBody(draft.body);
    toast.info(`Loaded ${tone} referral email starter template.`);
  };

  const handleToneChange = (nextTone: OutreachTone) => {
    setOutreachTone(nextTone);
    setTone(mapOutreachToneToTemplateTone(nextTone));
  };

  const runOutreachAction = async (
    channel: "email" | "linkedin",
    action: OutreachAction,
  ) => {
    if (!selectedContact) return;
    const isRefinement = action !== "generate";
    setAiFeedback(null);
    setPendingOverwrite(null);
    setActiveAction(action);
    try {
      const result = await generateOutreach.mutateAsync({
        channel,
        purpose: "referral",
        mode: channel === "email" ? emailMode : linkedinMode,
        tone: outreachTone,
        action,
        contactId: selectedContact.id,
        jobId: relatedJob?.id ?? null,
        customInstruction: customInstruction.trim() || undefined,
        ...(isRefinement
          ? channel === "email"
            ? {
                existingSubject: emailSubject.trim() || undefined,
                existingBody: emailBody.trim() || undefined,
              }
            : { existingBody: linkedinText.trim() || undefined }
          : {}),
      });

      const first = result.alternatives[0];
      if (channel === "email") {
        setEmailAlternatives(result.alternatives);
        setEmailProvider(result.provider);
        if (first) {
          setSelectedAltId(first.id);
          setEmailSubject(first.subject ?? "");
          if (action !== "improve_subject") {
            setEmailBody(first.body);
          }
          setHasManualEdits(false);
        }
      } else {
        setLinkedinAlternatives(result.alternatives);
        setLinkedinProvider(result.provider);
        if (first) {
          setSelectedAltId(first.id);
          setLinkedinText(first.body);
          setHasManualEdits(false);
        }
      }
      toast.success(
        action === "generate"
          ? `Generated ${result.alternatives.length} personalized suggestions.`
          : `Updated draft (${action.replace(/_/g, " ")}).`,
      );
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to generate suggestions right now. You can edit the starter template below.";
      setAiFeedback(message);
      toast.error(message);
    } finally {
      setActiveAction(null);
    }
  };

  const handleGenerateAlternatives = async (channel: "email" | "linkedin") => {
    const existingList = channel === "email" ? emailAlternatives : linkedinAlternatives;
    if (hasManualEdits && existingList.length > 0) {
      setPendingOverwrite({
        label: "Regenerating will replace your current edits.",
        run: () => void runOutreachAction(channel, "generate"),
      });
      return;
    }
    await runOutreachAction(channel, "generate");
  };

  const selectAlternative = (channel: "email" | "linkedin", alt: OutreachAlternativeDTO) => {
    if (alt.id === selectedAltId) return;
    const apply = () => {
      setSelectedAltId(alt.id);
      if (channel === "email") {
        setEmailSubject(alt.subject ?? "");
        setEmailBody(alt.body);
      } else {
        setLinkedinText(alt.body);
      }
      setHasManualEdits(false);
    };
    if (hasManualEdits) {
      setPendingOverwrite({
        label: "Switching alternatives will replace your current edits.",
        run: apply,
      });
      return;
    }
    apply();
  };

  const handleCopyLinkedIn = async () => {
    if (!selectedContact) return;
    await copy(linkedinText, "linkedin", "LinkedIn message copied to clipboard");
  };

  const handleSaveDraft = async () => {
    if (!selectedContact?.email) {
      toast.error("This referral contact does not have an email address saved.");
      return;
    }
    if (!isGmailConnected) {
      toast.error("Connect your Gmail account in Settings before saving a Gmail draft.");
      return;
    }
    setDeliveryFeedback(null);
    const sig = JSON.stringify({
      to: selectedContact.email,
      subject: emailSubject,
      body: emailBody,
    });
    if (draftKeyRef.current.signature !== sig) {
      draftKeyRef.current = { signature: sig, key: createIdempotencyKey() };
    }
    try {
      const result = await createGmailDraft.mutateAsync({
        to: selectedContact.email,
        subject: emailSubject,
        body: emailBody,
        idempotencyKey: draftKeyRef.current.key,
      });
      draftKeyRef.current = { signature: "", key: createIdempotencyKey() };
      setDeliveryFeedback({
        variant: "success",
        title: result.deduplicated ? "Draft already saved to Gmail" : "Draft saved to Gmail",
        message: `Draft saved in ${result.gmailEmail}.`,
      });
      toast.success(
        result.deduplicated ? "Existing Gmail draft confirmed." : "Draft saved to Gmail.",
      );
    } catch (error) {
      const baseMessage =
        error instanceof ApiClientError ? error.message : "Failed to save draft to Gmail.";
      const message =
        error instanceof ApiClientError && error.requestId
          ? `${baseMessage} (Ref: ${error.requestId})`
          : baseMessage;
      const recoverable =
        error instanceof ApiClientError &&
        (error.status >= 500 ||
          error.status === 429 ||
          error.code === "GMAIL_TEMPORARILY_UNAVAILABLE" ||
          error.code === "GMAIL_DRAFT_STATUS_UNKNOWN");
      setDeliveryFeedback({
        variant: "destructive",
        title: "Could not save Gmail draft",
        message,
        retryDraft: recoverable,
      });
      toast.error(message);
      if (
        error instanceof ApiClientError &&
        (error.code === "GMAIL_RECONNECT_REQUIRED" || error.code === "GMAIL_MISSING_SCOPE")
      ) {
        void gmailStatusQuery.refetch();
      }
    }
  };

  const handleRequestSend = () => {
    if (!selectedContact?.email) {
      toast.error("This referral contact does not have an email address saved.");
      return;
    }
    if (!isGmailConnected) {
      toast.error("Connect your Gmail account in Settings before sending emails.");
      return;
    }
    sendKeyRef.current = createIdempotencyKey();
    setApprovalOpen(true);
  };

  const handleConfirmSend = async () => {
    if (!selectedContact?.email) return;
    setDeliveryFeedback(null);
    try {
      const result = await sendGmailEmail.mutateAsync({
        to: selectedContact.email,
        subject: emailSubject,
        body: emailBody,
        idempotencyKey: sendKeyRef.current,
      });
      setApprovalOpen(false);
      setDeliveryFeedback({
        variant: "success",
        title: "Email sent",
        message: `Sent from ${result.gmailEmail} to ${selectedContact.email}.`,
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
      if (
        error instanceof ApiClientError &&
        (error.code === "GMAIL_RECONNECT_REQUIRED" || error.code === "GMAIL_MISSING_SCOPE")
      ) {
        void gmailStatusQuery.refetch();
      }
    }
  };

  if (referralsQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Referral Outreach" />
        <ListSkeleton rows={4} />
      </div>
    );
  }

  if (referralsQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Referral Outreach" />
        <ErrorState
          description={
            referralsQuery.error instanceof ApiClientError
              ? referralsQuery.error.message
              : "Could not load referral contacts from the server."
          }
          onRetry={() => void referralsQuery.refetch()}
        />
      </div>
    );
  }

  if (contacts.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Referral Outreach" />
        <EmptyState
          icon={Users}
          title="No referral contacts available"
          description="Add a referral contact first to compose LinkedIn messages or referral emails."
          action={
            <Button asChild>
              <Link href="/referrals">Add Referral Contact</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const recipientEmail = selectedContact?.email ?? "";
  const isGenerating = generateOutreach.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Referral Outreach"
        description="Draft concise LinkedIn messages or personalized referral emails using your saved profile and contact details."
      />

      {!gmailStatusQuery.isLoading && !isGmailConnected && (
        <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
          <Mail className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <AlertTitle className="text-amber-100">
                {isGmailNeedsReconnect ? "Gmail reconnection required" : "Gmail not connected"}
              </AlertTitle>
              <AlertDescription className="text-amber-200/90">
                {isGmailNeedsReconnect
                  ? gmailStatusQuery.data?.reconnectReason ||
                    "Your Gmail authorization has expired or been revoked. Please reconnect Gmail in Settings."
                  : "Connect Gmail in Settings to save referral drafts or send approved emails. LinkedIn messages remain ready to copy."}
              </AlertDescription>
            </div>
            <Button size="sm" asChild>
              <Link href="/settings?returnTo=/outreach">
                <Link2 className="h-3.5 w-3.5" />
                {isGmailNeedsReconnect ? "Reconnect Gmail" : "Connect Gmail"}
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
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div>
              <AlertTitle>{deliveryFeedback.title}</AlertTitle>
              <AlertDescription>{deliveryFeedback.message}</AlertDescription>
            </div>
            {deliveryFeedback.retryDraft && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={createGmailDraft.isPending}
                onClick={() => void handleSaveDraft()}
              >
                {createGmailDraft.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Retry Save Draft
              </Button>
            )}
          </div>
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Selected Contact</CardTitle>
            <CardDescription>Choose who you want to reach out to.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select value={selectedContactId} onValueChange={setSelectedContactId}>
              <SelectTrigger aria-label="Select referral contact">
                <SelectValue placeholder="Choose a contact" />
              </SelectTrigger>
              <SelectContent>
                {contacts.map((contact) => (
                  <SelectItem key={contact.id} value={contact.id}>
                    {contact.name} · {contact.company}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="space-y-1.5">
              <Label>Target role (optional)</Label>
              <Select
                value={selectedJobId || "auto"}
                onValueChange={(value) => setSelectedJobId(value === "auto" ? "" : value)}
              >
                <SelectTrigger aria-label="Select target job">
                  <SelectValue placeholder="Match by company automatically" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto-match by company</SelectItem>
                  {jobs.map((job) => (
                    <SelectItem key={job.id} value={job.id}>
                      {job.role} · {job.company}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedContact && (
              <div className="rounded-xl border border-border bg-[#111114] p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <Avatar className="h-11 w-11">
                    <AvatarFallback>{getInitials(selectedContact.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {selectedContact.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {selectedContact.designation || "Role not specified"}
                    </p>
                    <p className="text-xs font-medium text-orange-300">{selectedContact.company}</p>
                  </div>
                </div>

                <Badge variant="secondary">{selectedContact.sourceType}</Badge>

                <div className="space-y-1.5 text-xs text-zinc-400">
                  <p className="truncate">{selectedContact.email ?? "No email saved"}</p>
                  {relatedJob && (
                    <p className="text-zinc-300">
                      Target role: <span className="font-medium">{relatedJob.role}</span>
                    </p>
                  )}
                  {selectedContact.notes && (
                    <p className="pt-1 leading-relaxed text-muted-foreground">
                      {selectedContact.notes}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="outreach-instruction">Custom focus (optional)</Label>
              <Textarea
                id="outreach-instruction"
                rows={2}
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                placeholder="e.g., Mention my real-time code editor project and keep it brief"
                maxLength={500}
              />
            </div>

            <div className="space-y-2 pt-1">
              <Label>Writing tone</Label>
              <OutreachToneSelector compact value={outreachTone} onChange={handleToneChange} />
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Outreach Workspace</CardTitle>
            <CardDescription>
              Generate tailored suggestions, pick and edit your favorite, then copy for LinkedIn or
              send via Gmail after review.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {aiFeedback && (
              <Alert className="mb-4 border-amber-500/35 bg-amber-500/10 text-amber-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <AlertDescription>{aiFeedback}</AlertDescription>
              </Alert>
            )}

            {pendingOverwrite && (
              <Alert className="mb-4 border-amber-500/35 bg-amber-500/10 text-amber-100">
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

            <Tabs
              value={activeTab}
              onValueChange={(value) => {
                setActiveTab(value as "linkedin" | "email");
                setAiFeedback(null);
              }}
            >
              <TabsList className="grid w-full grid-cols-2 sm:w-fit">
                <TabsTrigger value="linkedin">
                  <Linkedin className="h-3.5 w-3.5" />
                  LinkedIn Message
                </TabsTrigger>
                <TabsTrigger value="email">
                  <Mail className="h-3.5 w-3.5" />
                  Referral Email
                </TabsTrigger>
              </TabsList>

              <TabsContent value="linkedin" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                  <div className="space-y-1.5 min-w-[220px]">
                    <Label>Message style</Label>
                    <Select
                      value={linkedinMode}
                      onValueChange={(v) => setLinkedinMode(v as LinkedInOutreachMode)}
                    >
                      <SelectTrigger aria-label="Select LinkedIn message style">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LINKEDIN_MODES.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    type="button"
                    onClick={() => void handleGenerateAlternatives("linkedin")}
                    disabled={isGenerating}
                  >
                    {isGenerating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Generate Alternatives
                  </Button>
                </div>

                {linkedinAlternatives.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-end">
                      <EmailProviderBadge provider={linkedinProvider} />
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      {linkedinAlternatives.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => selectAlternative("linkedin", alt)}
                          className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            selectedAltId === alt.id
                              ? "border-primary bg-primary/10"
                              : "border-border bg-[#111114] hover:border-zinc-600"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-semibold text-foreground">{alt.label}</span>
                            <Badge variant="secondary" className="text-[10px] py-0 tabular-nums">
                              {alt.wordCount}w
                            </Badge>
                          </div>
                          <p className="line-clamp-3 text-[11px] text-muted-foreground leading-relaxed">
                            {alt.body}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <RefinementActionBar
                  channel="linkedin"
                  disabled={isGenerating}
                  activeAction={activeAction}
                  hasBody={Boolean(linkedinText.trim())}
                  hasSubject={false}
                  onRefine={(action) => void runOutreachAction("linkedin", action)}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="linkedin-msg">LinkedIn note / message</Label>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {countWords(linkedinText)} words · {linkedinText.length} characters
                  </span>
                </div>
                <Textarea
                  id="linkedin-msg"
                  rows={7}
                  value={linkedinText}
                  onChange={(event) => {
                    setLinkedinText(event.target.value);
                    setHasManualEdits(true);
                  }}
                  className="leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Button type="button" variant="outline" onClick={loadStarterLinkedIn}>
                    <RefreshCw className="h-4 w-4 text-primary" />
                    Load Template
                  </Button>
                  <Button type="button" onClick={handleCopyLinkedIn}>
                    {copiedKey === "linkedin" ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedKey === "linkedin" ? "Copied!" : "Copy LinkedIn Message"}
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="email" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                  <div className="space-y-1.5 min-w-[220px]">
                    <Label>Email style</Label>
                    <Select
                      value={emailMode}
                      onValueChange={(v) => setEmailMode(v as EmailOutreachMode)}
                    >
                      <SelectTrigger aria-label="Select referral email style">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EMAIL_MODES.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    type="button"
                    onClick={() => void handleGenerateAlternatives("email")}
                    disabled={isGenerating}
                  >
                    {isGenerating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Generate Alternatives
                  </Button>
                </div>

                {emailAlternatives.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-end">
                      <EmailProviderBadge provider={emailProvider} />
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      {emailAlternatives.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => selectAlternative("email", alt)}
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

                <RefinementActionBar
                  channel="email"
                  disabled={isGenerating}
                  activeAction={activeAction}
                  hasBody={Boolean(emailBody.trim())}
                  hasSubject={Boolean(emailSubject.trim())}
                  onRefine={(action) => void runOutreachAction("email", action)}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="outreach-to">Recipient</Label>
                    <Input
                      id="outreach-to"
                      value={recipientEmail}
                      placeholder="No email saved for this contact"
                      readOnly
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="outreach-subject">Subject</Label>
                    <Input
                      id="outreach-subject"
                      value={emailSubject}
                      onChange={(event) => {
                        setEmailSubject(event.target.value);
                        setHasManualEdits(true);
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="outreach-body">Email body</Label>
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {countWords(emailBody)} words
                    </span>
                  </div>
                  <Textarea
                    id="outreach-body"
                    rows={10}
                    value={emailBody}
                    onChange={(event) => {
                      setEmailBody(event.target.value);
                      setHasManualEdits(true);
                    }}
                    className="font-mono text-[13px] leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Button type="button" variant="outline" onClick={loadStarterEmail}>
                    <RefreshCw className="h-4 w-4 text-primary" />
                    Load Template
                  </Button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSaveDraft}
                      disabled={
                        !isGmailConnected ||
                        !recipientEmail ||
                        createGmailDraft.isPending ||
                        sendGmailEmail.isPending
                      }
                    >
                      {createGmailDraft.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileEdit className="h-4 w-4" />
                      )}
                      Save Gmail Draft
                    </Button>
                    <Button
                      type="button"
                      onClick={handleRequestSend}
                      disabled={
                        !isGmailConnected ||
                        !recipientEmail ||
                        sendGmailEmail.isPending ||
                        createGmailDraft.isPending ||
                        !emailSubject.trim() ||
                        !emailBody.trim()
                      }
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
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>

      <EmailApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        senderEmail={gmailEmail}
        recipientEmail={recipientEmail}
        subject={emailSubject}
        body={emailBody}
        isSubmitting={sendGmailEmail.isPending}
        onConfirm={handleConfirmSend}
      />
    </div>
  );
}
