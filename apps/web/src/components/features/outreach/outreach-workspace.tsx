"use client";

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
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmailApprovalDialog } from "@/components/features/emails/email-approval-dialog";
import { ToneSelector } from "@/components/features/emails/tone-selector";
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
import { useProfile } from "@/hooks/use-profile";
import { useReferrals } from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";
import { buildLinkedInMessageTemplate, buildReferralEmailTemplate } from "@/lib/email-templates";
import { getInitials } from "@/lib/format";
import type { EmailTone } from "@/types";

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `outreach-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OutreachWorkspace() {
  const searchParams = useSearchParams();
  const referralsQuery = useReferrals();
  const jobsQuery = useJobs();
  const profileQuery = useProfile();
  const gmailStatusQuery = useGmailStatus();
  const createGmailDraft = useCreateGmailDraft();
  const sendGmailEmail = useSendGmailEmail();
  const { copiedKey, copy } = useCopyToClipboard();

  const contacts = referralsQuery.data?.referrals ?? [];
  const jobs = jobsQuery.data?.jobs ?? [];
  const candidateName = profileQuery.data?.user.name ?? "";
  const isGmailConnected = Boolean(gmailStatusQuery.data?.connected);
  const gmailEmail = gmailStatusQuery.data?.gmailEmail ?? null;

  const [selectedContactId, setSelectedContactId] = useState<string>(
    searchParams.get("contactId") ?? "",
  );
  const [tone, setTone] = useState<EmailTone>("friendly");
  const [linkedinText, setLinkedinText] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [deliveryFeedback, setDeliveryFeedback] = useState<{
    variant: "success" | "destructive";
    title: string;
    message: string;
  } | null>(null);
  const sendKeyRef = useRef<string>(createIdempotencyKey());

  useEffect(() => {
    if (!selectedContactId && contacts.length > 0 && contacts[0]) {
      setSelectedContactId(contacts[0].id);
    }
  }, [contacts, selectedContactId]);

  const selectedContact = contacts.find((c) => c.id === selectedContactId);
  const relatedJob = jobs.find(
    (j) =>
      selectedContact &&
      j.company.toLowerCase() === selectedContact.company.toLowerCase(),
  );

  const generateLinkedIn = () => {
    if (!selectedContact) return;
    const message = buildLinkedInMessageTemplate({
      contact: selectedContact,
      tone,
      jobTitle: relatedJob?.role,
      candidateName,
    });
    setLinkedinText(message);
    toast.info(`Loaded ${tone} LinkedIn starter template.`);
  };

  const generateEmail = () => {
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

  useEffect(() => {
    if (!selectedContact) return;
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
  }, [selectedContact, relatedJob?.role, tone, candidateName]);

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
    try {
      const result = await createGmailDraft.mutateAsync({
        to: selectedContact.email,
        subject: emailSubject,
        body: emailBody,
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Referral Outreach"
        description="Draft LinkedIn messages or send referral emails through your connected Gmail account."
      />

      {!gmailStatusQuery.isLoading && !isGmailConnected && (
        <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
          <Mail className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <AlertTitle className="text-amber-100">Gmail not connected</AlertTitle>
              <AlertDescription className="text-amber-200/90">
                Connect Gmail in Settings to save referral drafts or send emails directly. LinkedIn
                copy remains available.
              </AlertDescription>
            </div>
            <Button size="sm" asChild>
              <Link href="/settings?returnTo=/outreach">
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

            <div className="space-y-2 pt-1">
              <Label>Message tone</Label>
              <ToneSelector value={tone} onChange={setTone} />
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Outreach Workspace</CardTitle>
            <CardDescription>
              Switch between LinkedIn DM and Referral Email, edit freely, then copy or send via
              Gmail.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="linkedin">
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="linkedin-msg">LinkedIn note / DM</Label>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {linkedinText.length} characters
                  </span>
                </div>
                <Textarea
                  id="linkedin-msg"
                  rows={8}
                  value={linkedinText}
                  onChange={(event) => setLinkedinText(event.target.value)}
                  className="leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Button type="button" variant="outline" onClick={generateLinkedIn}>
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
                      onChange={(event) => setEmailSubject(event.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="outreach-body">Email body</Label>
                  <Textarea
                    id="outreach-body"
                    rows={10}
                    value={emailBody}
                    onChange={(event) => setEmailBody(event.target.value)}
                    className="font-mono text-[13px] leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Button type="button" variant="outline" onClick={generateEmail}>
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
