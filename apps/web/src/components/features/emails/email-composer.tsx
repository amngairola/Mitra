"use client";

import type {
  EmailProvider,
  GenerateOutreachResponse,
  OutreachAction,
  OutreachAlternativeDTO,
  OutreachPurpose,
  OutreachTone,
  ReferralSuggestionDTO,
} from "@applyflow/shared";
import {
  AlertCircle,
  Briefcase,
  Check,
  Copy,
  ExternalLink,
  Linkedin,
  Loader2,
  Mail,
  RefreshCw,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { ContactDiscoveryPanel } from "@/components/features/emails/contact-discovery-panel";
import {
  EmailProviderBadge,
  mapOutreachToneToTemplateTone,
  OutreachToneSelector,
  RefinementActionBar,
} from "@/components/features/emails/outreach-controls";
import { EmptyState } from "@/components/shared/empty-state";
import { FormFieldError } from "@/components/shared/form-field-error";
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
import { useJob, useJobs } from "@/hooks/use-jobs";
import { useGenerateOutreach } from "@/hooks/use-outreach";
import { useProfile } from "@/hooks/use-profile";
import { ApiClientError } from "@/lib/api-client";
import {
  assignEmailToField,
  buildGmailComposeUrl,
  buildLinkedInReferralNote,
  formatCompleteEmailForCopy,
  getEmailAssignmentField,
  getSafeLinkedInProfileUrl,
  getUserSavedLinkedInUrl,
  parseEmailList,
  type RecipientField,
} from "@/lib/compose-helpers";
import {
  deriveJobComposerPatch,
  shouldShowEmailEditor,
  type EmailComposerState,
} from "@/lib/composer-state";
import { emailComposerSchema, type EmailComposerFormValues } from "@/lib/schemas/email.schema";
import { getSafeExternalUrl } from "@/lib/utils";
import { referralsService } from "@/services/referrals.service";
import type { EmailTone } from "@/types";

const COMPOSER_DRAFT_STORAGE_KEY = "applyflow_composer_draft";

type EmailPlatform = "gmail" | "other";

const PURPOSE_OPTIONS: ReadonlyArray<{ value: OutreachPurpose; label: string }> = [
  { value: "job_application", label: "Direct job application" },
  { value: "startup_cold_email", label: "Startup cold outreach" },
  { value: "recruiter_outreach", label: "Recruiter outreach" },
  { value: "founder_outreach", label: "Founder outreach" },
  { value: "referral", label: "Referral request" },
  { value: "follow_up_application", label: "Follow-up after application" },
  { value: "follow_up_assessment", label: "Follow-up after assessment" },
  { value: "general", label: "General professional email" },
];

export function EmailComposerView() {
  const searchParams = useSearchParams();
  const jobIdFromQuery = searchParams.get("jobId");
  const { isGuest, guardGuestAction } = useGuestGuard();

  const jobsQuery = useJobs({ limit: 100 });
  const profileQuery = useProfile();
  const generateOutreach = useGenerateOutreach();
  const { copiedKey, copy } = useCopyToClipboard();

  const [platform, setPlatform] = useState<EmailPlatform>("gmail");
  const [selectedJobId, setSelectedJobId] = useState<string>(jobIdFromQuery ?? "");
  const selectedJobDetailQuery = useJob(selectedJobId);

  const [composerState, setComposerState] = useState<EmailComposerState>("initial");
  const [purpose, setPurpose] = useState<OutreachPurpose>(
    jobIdFromQuery ? "job_application" : "startup_cold_email",
  );
  const [outreachTone, setOutreachTone] = useState<OutreachTone>("professional_direct");
  const [companyOverride, setCompanyOverride] = useState("");
  const [roleOverride, setRoleOverride] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [ccInput, setCcInput] = useState("");
  const [bccInput, setBccInput] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(true);
  const [customInstruction, setCustomInstruction] = useState("");
  const [generatedMeta, setGeneratedMeta] = useState<GenerateOutreachResponse["contextSummary"] | null>(null);
  const [generatedProvider, setGeneratedProvider] = useState<EmailProvider | null>(null);
  const [generatedWarnings, setGeneratedWarnings] = useState<string[]>([]);
  const [generatedOmittedFacts, setGeneratedOmittedFacts] = useState<string[]>([]);
  const [activeAction, setActiveAction] = useState<OutreachAction | null>(null);
  const [alternatives, setAlternatives] = useState<OutreachAlternativeDTO[]>([]);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    label: string;
    run: () => void;
  } | null>(null);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [gmailUrlWarning, setGmailUrlWarning] = useState<string | null>(null);

  // Independent parallel referral discovery state (Operation B)
  const [isDiscoveringReferrals, setIsDiscoveringReferrals] = useState(false);
  const [hasSearchedReferrals, setHasSearchedReferrals] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralSuggestions, setReferralSuggestions] = useState<ReferralSuggestionDTO[]>([]);
  const [searchedCompanyLabel, setSearchedCompanyLabel] = useState("");

  const restoredDraftRef = useRef(false);
  const seededGuestSampleRef = useRef(false);
  const manualRecipientEmailRef = useRef(false);
  const manualRecipientNameRef = useRef(false);
  const lastSyncedJobIdRef = useRef<string | null>(null);

  const jobs = jobsQuery.data?.jobs ?? [];
  const selectedJob = selectedJobId ? selectedJobDetailQuery.data : undefined;
  const userLinkedInUrl = getUserSavedLinkedInUrl(profileQuery.data?.links ?? []);
  const candidateName = profileQuery.data?.user.name ?? "";

  const {
    register,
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
    if (!isGuest || seededGuestSampleRef.current || hasRestoredDraft || alternatives.length > 0) {
      return;
    }
    seededGuestSampleRef.current = true;
    const sampleAlts: OutreachAlternativeDTO[] = [
      {
        id: "guest-sample-1",
        style: "project_focused",
        label: "Balanced & Direct (Sample)",
        subject: "Full-Stack Product Engineer — real-time sync & React experience",
        body: "Hi Priya,\n\nI saw the Full-Stack Product Engineer opening at Linear Labs and wanted to share my background.\n\nMost recently, I built SyncBoard, a real-time collaborative workspace in Next.js, Socket.IO, and PostgreSQL, and interned at CloudForge Systems where I cut API P95 latency by 42%.\n\nIf it looks like a fit, I would be grateful for a referral or quick chat on the team's roadmap.\n\nBest regards,\nAlex Rivera",
        wordCount: 68,
      },
      {
        id: "guest-sample-2",
        style: "concise",
        label: "Concise (Sample)",
        subject: "Quick note on Full-Stack Product Engineer at Linear Labs",
        body: "Hi Priya,\n\nGreat meeting you at the TypeScript meetup! I'm applying for Linear Labs' Full-Stack Product Engineer role.\n\nWith SyncBoard (Next.js + WebSockets) and backend latency optimization work at CloudForge Systems, I'd love to contribute to your product engineering team. Would you be open to referring me?\n\nThanks,\nAlex Rivera",
        wordCount: 53,
      },
    ];
    setCompanyOverride("Linear Labs");
    setRoleOverride("Full-Stack Product Engineer");
    setRecipientName("Priya Nair");
    setValue("recipientEmail", "priya.nair@example.com", { shouldValidate: false });
    setAlternatives(sampleAlts);
    setSelectedAltId(sampleAlts[0]!.id);
    setValue("subject", sampleAlts[0]!.subject ?? "", { shouldValidate: false });
    setValue("body", sampleAlts[0]!.body, { shouldValidate: false });
    setComposerState("generated");
  }, [isGuest, hasRestoredDraft, alternatives.length, setValue]);

  useEffect(() => {
    if (restoredDraftRef.current || typeof window === "undefined") return;
    restoredDraftRef.current = true;
    try {
      const savedRaw = window.sessionStorage.getItem(COMPOSER_DRAFT_STORAGE_KEY);
      if (!savedRaw) return;
      const saved = JSON.parse(savedRaw) as Partial<EmailComposerFormValues>;
      if (saved.recipientEmail) {
        setValue("recipientEmail", saved.recipientEmail);
        manualRecipientEmailRef.current = true;
      }
      if (saved.subject || saved.body) {
        if (saved.subject) setValue("subject", saved.subject);
        if (saved.body) setValue("body", saved.body);
        setHasRestoredDraft(true);
        setComposerState("editing");
      }
      if (saved.tone) setValue("tone", saved.tone);
    } catch {
      // Ignore malformed session draft
    }
  }, [setValue]);

  useEffect(() => {
    if (jobIdFromQuery && jobIdFromQuery !== selectedJobId) {
      setSelectedJobId(jobIdFromQuery);
      setPurpose("job_application");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobIdFromQuery]);

  useEffect(() => {
    if (!selectedJob) return;
    if (lastSyncedJobIdRef.current === selectedJob.id) return;
    lastSyncedJobIdRef.current = selectedJob.id;

    const patch = deriveJobComposerPatch({
      job: selectedJob,
      manualRecipientEmail: manualRecipientEmailRef.current,
      manualRecipientName: manualRecipientNameRef.current,
      currentRecipientEmail: currentRecipient,
      currentRecipientName: recipientName,
    });
    setCompanyOverride(patch.company);
    setRoleOverride(patch.role);
    if (patch.recipientEmail && patch.recipientEmail !== currentRecipient) {
      setValue("recipientEmail", patch.recipientEmail, { shouldValidate: false });
    }
    if (patch.recipientName && patch.recipientName !== recipientName) {
      setRecipientName(patch.recipientName);
    }
  }, [selectedJob, currentRecipient, recipientName, setValue]);

  const handleJobSelectionChange = (value: string) => {
    const nextId = value === "none" ? "" : value;
    setSelectedJobId(nextId);
    lastSyncedJobIdRef.current = null;
    if (!nextId) {
      setCompanyOverride("");
      setRoleOverride("");
    }
  };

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

  const runReferralDiscovery = async (targetCompany: string, targetRole?: string, jobId?: string) => {
    const cleanCompany = targetCompany.trim();
    if (!cleanCompany) {
      setReferralSuggestions([]);
      setHasSearchedReferrals(false);
      setReferralError(null);
      setSearchedCompanyLabel("");
      return;
    }

    setIsDiscoveringReferrals(true);
    setReferralError(null);
    setSearchedCompanyLabel(cleanCompany);

    try {
      const res = await referralsService.suggest({
        company: cleanCompany,
        role: targetRole?.trim() || undefined,
        jobId: jobId || undefined,
        limit: 15,
      });
      setReferralSuggestions(res.suggestions);
      setHasSearchedReferrals(true);
    } catch (error) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : "Could not search your referral contacts right now.";
      setReferralError(msg);
      setHasSearchedReferrals(true);
    } finally {
      setIsDiscoveringReferrals(false);
    }
  };

  const runGenerateOrRefine = async (
    action: OutreachAction,
    options?: { parallelReferralDiscovery?: boolean },
  ) => {
    if (guardGuestAction("Generating personalized AI outreach")) return;
    const targetCompany = (companyOverride.trim() || selectedJob?.company || "").trim();
    const targetRole = (roleOverride.trim() || selectedJob?.role || "").trim();
    const isRefinement = action !== "generate";
    const isGeneralReady =
      purpose === "general" && Boolean(recipientName.trim() || customInstruction.trim());

    if (!isRefinement && !selectedJobId && !targetCompany && !isGeneralReady) {
      const msg =
        purpose === "general"
          ? "Add a recipient name, company, or custom focus before generating templates."
          : "Select a saved job or enter a target company name before generating templates.";
      setAiFeedback(msg);
      return;
    }

    setAiFeedback(null);
    setGmailUrlWarning(null);
    setPendingOverwrite(null);
    setActiveAction(action);
    if (!isRefinement) {
      setComposerState("generating");
    }

    const emailTask = (async () => {
      try {
        const result = await generateOutreach.mutateAsync({
          channel: "email",
          purpose,
          tone: outreachTone,
          action,
          jobId: selectedJobId || null,
          companyName: targetCompany || undefined,
          roleTitle: targetRole || undefined,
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

        if (
          result.recipientEmail &&
          !manualRecipientEmailRef.current &&
          !currentRecipient.trim()
        ) {
          setValue("recipientEmail", result.recipientEmail, { shouldValidate: false });
        }
        if (result.ccEmails?.length && !ccInput.trim()) {
          setCcInput(result.ccEmails.join(", "));
        }
        if (result.bccEmails?.length && !bccInput.trim()) {
          setBccInput(result.bccEmails.join(", "));
        }

        const first = result.alternatives[0];
        if (first) {
          setSelectedAltId(first.id);
          setValue("subject", first.subject ?? "", { shouldValidate: false });
          if (action !== "improve_subject") {
            setValue("body", first.body, { shouldValidate: false });
          }
          setHasManualEdits(false);
          setHasRestoredDraft(false);
        }
        setComposerState("generated");
        toast.success(
          action === "generate"
            ? `Generated ${result.alternatives.length} personalized email templates.`
            : `Updated draft (${action.replace(/_/g, " ")}).`,
        );
      } catch (error) {
        const message =
          error instanceof ApiClientError
            ? error.message
            : "Unable to generate personalized emails right now. Please try again.";
        setAiFeedback(message);
        setComposerState(alternatives.length > 0 || hasRestoredDraft ? "editing" : "error");
        toast.error(message);
      } finally {
        setActiveAction(null);
      }
    })();

    // Operation A (AI generation) & Operation B (Referral discovery) run concurrently without blocking each other
    if (!isRefinement && options?.parallelReferralDiscovery !== false && targetCompany) {
      await Promise.all([
        emailTask,
        runReferralDiscovery(targetCompany, targetRole, selectedJobId || undefined),
      ]);
      return;
    }

    await emailTask;
  };

  const handleGenerate = () => {
    if (hasManualEdits && (currentBody.trim() || currentSubject.trim())) {
      applyDraftOverwrite("Regenerating will replace your current edits.", () => {
        void runGenerateOrRefine("generate", { parallelReferralDiscovery: true });
      });
      return;
    }
    void runGenerateOrRefine("generate", { parallelReferralDiscovery: true });
  };

  const selectAlternative = (alt: OutreachAlternativeDTO) => {
    if (alt.id === selectedAltId) return;
    applyDraftOverwrite("Switching alternatives will replace your current edits.", () => {
      setSelectedAltId(alt.id);
      setValue("subject", alt.subject ?? "", { shouldValidate: false });
      setValue("body", alt.body, { shouldValidate: false });
      setHasManualEdits(false);
      setGmailUrlWarning(null);
      setComposerState("generated");
    });
  };

  const handleAssignContactEmail = (email: string, field: RecipientField) => {
    const currentAssigned = getEmailAssignmentField(email, {
      to: currentRecipient,
      cc: ccInput,
      bcc: bccInput,
    });
    const nextAction = currentAssigned === field ? "remove" : field;
    const updated = assignEmailToField({
      email,
      targetField: nextAction,
      to: currentRecipient,
      cc: ccInput,
      bcc: bccInput,
    });

    if (field === "to" || currentAssigned === "to") {
      manualRecipientEmailRef.current = Boolean(updated.to.trim());
    }
    setValue("recipientEmail", updated.to, { shouldValidate: false });
    setCcInput(updated.cc);
    setBccInput(updated.bcc);
    setGmailUrlWarning(null);

    if (nextAction === "remove") {
      toast.info(`Removed ${email} from recipients.`);
    } else {
      toast.success(`Added ${email} to ${nextAction.toUpperCase()}.`);
    }
  };

  const handleOpenInGmail = () => {
    setGmailUrlWarning(null);
    const built = buildGmailComposeUrl({
      to: currentRecipient,
      cc: ccInput,
      bcc: bccInput,
      subject: currentSubject,
      body: currentBody,
    });

    if (built.tooLong) {
      const msg =
        "Your email is too long to fit safely in a Gmail Compose URL. Use the Copy buttons above and paste it directly into Gmail.";
      setGmailUrlWarning(msg);
      toast.info(msg);
      return;
    }

    window.open(built.url, "_blank", "noopener,noreferrer");
  };

  const handleCopyCompleteEmail = () => {
    const completeText = formatCompleteEmailForCopy({
      to: currentRecipient,
      cc: ccInput,
      bcc: bccInput,
      subject: currentSubject,
      body: currentBody,
    });
    void copy(completeText, "complete-email", "Complete email copied to clipboard");
  };

  const isGenerating = generateOutreach.isPending;
  const showEditor = shouldShowEmailEditor({
    state: composerState,
    hasGeneratedDraft: alternatives.length > 0,
    hasRestoredDraft,
  });

  const ccList = parseEmailList(ccInput);
  const bccList = parseEmailList(bccInput);
  const toList = parseEmailList(currentRecipient);

  const profileCounts = profileQuery.data
    ? {
        skills: profileQuery.data.skills.length,
        projects: profileQuery.data.projects.length,
        experience: profileQuery.data.experience.length,
        links: profileQuery.data.links.filter((l) => l.isActive).length,
      }
    : null;

  const activeCompany = (companyOverride.trim() || selectedJob?.company || "").trim();
  const activeRole = (roleOverride.trim() || selectedJob?.role || "").trim();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compose Mail"
        description="Generate personalized emails from your saved job and Career Profile, match referral contacts in parallel, edit fields, and copy or open in Gmail."
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Compose Message</CardTitle>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {composerState}
                    </Badge>
                  </div>
                  <CardDescription>
                    {showEditor
                      ? "Pick an alternative, customize recipients/subject/body, and copy or open in Gmail."
                      : "Select your email platform and target job, then generate tailored templates alongside referral suggestions."}
                  </CardDescription>
                </div>
                {profileCounts && (
                  <Badge variant="secondary" className="gap-1.5 text-[11px] font-normal">
                    <UserCheck className="h-3 w-3 text-emerald-400" />
                    Profile ready: {profileCounts.projects} projects · {profileCounts.skills} skills
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Step 1: Platform, Outreach Type, Linked Job */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Email platform</Label>
                  <Select
                    value={platform}
                    onValueChange={(v) => setPlatform(v as EmailPlatform)}
                  >
                    <SelectTrigger aria-label="Email platform">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gmail">Gmail (Web Compose)</SelectItem>
                      <SelectItem value="other">Other Email Client (Copy &amp; Paste)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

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
                    onValueChange={handleJobSelectionChange}
                  >
                    <SelectTrigger aria-label="Linked job">
                      <SelectValue placeholder="Choose a saved job" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No linked job</SelectItem>
                      {jobs.map((job) => (
                        <SelectItem key={job.id} value={job.id}>
                          {job.company} — {job.role}
                        </SelectItem>
                      ))}
                      {selectedJob && !jobs.some((j) => j.id === selectedJob.id) && (
                        <SelectItem value={selectedJob.id}>
                          {selectedJob.company} — {selectedJob.role}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {selectedJobId && selectedJobDetailQuery.isLoading && (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-[#111114] px-3.5 py-2.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  Loading latest saved job details…
                </div>
              )}

              {selectedJobId && selectedJobDetailQuery.isError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <AlertDescription>
                    Could not load the selected job (it may have been deleted or belong to another account).
                  </AlertDescription>
                </Alert>
              )}

              {selectedJob && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                      <Briefcase className="h-3.5 w-3.5" />
                      Auto-populated from saved job: {selectedJob.company} — {selectedJob.role}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedJob.location && (
                        <Badge variant="outline" className="text-[10px]">
                          {selectedJob.location}
                        </Badge>
                      )}
                      {selectedJob.experienceLevel && (
                        <Badge variant="outline" className="text-[10px]">
                          {selectedJob.experienceLevel}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {selectedJob.extractedDetails?.requiredSkills &&
                    selectedJob.extractedDetails.requiredSkills.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-muted-foreground">Detected skills:</span>
                        {selectedJob.extractedDetails.requiredSkills.slice(0, 8).map((skill) => (
                          <Badge key={skill} variant="secondary" className="text-[10px] py-0">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    )}
                  <details className="text-muted-foreground">
                    <summary className="cursor-pointer text-[11px] font-medium text-zinc-300">
                      View full job description &amp; requirements sent to AI
                    </summary>
                    <p className="mt-1.5 max-h-36 overflow-y-auto whitespace-pre-line text-[11px] leading-relaxed">
                      {selectedJob.description}
                    </p>
                  </details>
                </div>
              )}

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
                    onChange={(e) => {
                      manualRecipientNameRef.current = true;
                      setRecipientName(e.target.value);
                    }}
                    placeholder="Optional"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="composer-recipient">Recipient email (To)</Label>
                  <div className="flex items-center gap-3">
                    {toList.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void copy(currentRecipient.trim(), "copy-to", "Recipient email copied")
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-primary"
                      >
                        {copiedKey === "copy-to" ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        Copy Recipient Email
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowCcBcc((prev) => !prev)}
                      className="text-[11px] font-medium text-primary hover:underline"
                    >
                      {showCcBcc ? "Hide CC / BCC" : "+ Show CC / BCC"}
                    </button>
                  </div>
                </div>
                <Input
                  id="composer-recipient"
                  type="email"
                  placeholder="hiring@company.com (optional — or select a referral below)"
                  {...register("recipientEmail", {
                    onChange: () => {
                      manualRecipientEmailRef.current = true;
                      setGmailUrlWarning(null);
                    },
                  })}
                />
                <FormFieldError message={errors.recipientEmail?.message} />
                {showCcBcc && (
                  <div className="grid gap-3 pt-1 sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="composer-cc" className="text-xs text-muted-foreground">
                          CC (comma-separated)
                        </Label>
                        {ccList.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void copy(ccList.join(", "), "copy-cc", "CC copied")}
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-primary"
                          >
                            {copiedKey === "copy-cc" ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            Copy CC
                          </button>
                        )}
                      </div>
                      <Input
                        id="composer-cc"
                        value={ccInput}
                        onChange={(e) => {
                          setCcInput(e.target.value);
                          setGmailUrlWarning(null);
                        }}
                        placeholder="recruiter@company.com"
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="composer-bcc" className="text-xs text-muted-foreground">
                          BCC (comma-separated)
                        </Label>
                        {bccList.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void copy(bccList.join(", "), "copy-bcc", "BCC copied")}
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-primary"
                          >
                            {copiedKey === "copy-bcc" ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            Copy BCC
                          </button>
                        )}
                      </div>
                      <Input
                        id="composer-bcc"
                        value={bccInput}
                        onChange={(e) => {
                          setBccInput(e.target.value);
                          setGmailUrlWarning(null);
                        }}
                        placeholder="Optional"
                        className="text-xs"
                      />
                    </div>
                  </div>
                )}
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

              <div className="space-y-2">
                <Label>Writing tone</Label>
                <OutreachToneSelector value={outreachTone} onChange={handleOutreachToneChange} />
              </div>

              {/* Primary CTA: Generate Mail + parallel Referral Discovery */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  {showEditor
                    ? "Regenerate anytime or adjust recipients from suggested referrals."
                    : "Generates 3 tailored email templates and searches matching referral contacts in parallel."}
                </p>
                <Button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : alternatives.length > 0 ? (
                    <RefreshCw className="h-4 w-4" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {isGenerating
                    ? "Generating Templates…"
                    : alternatives.length > 0
                      ? "Regenerate Mail"
                      : "Generate Mail"}
                </Button>
              </div>

              {aiFeedback && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                    <AlertDescription>{aiFeedback}</AlertDescription>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={isGenerating}
                      onClick={() =>
                        void runGenerateOrRefine("generate", { parallelReferralDiscovery: false })
                      }
                    >
                      Retry
                    </Button>
                  </div>
                </Alert>
              )}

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

              {/* Step 2: AI Generated Editor + Copy Actions + Open in Gmail */}
              {showEditor && (
                <div className="space-y-5 border-t border-border pt-5">
                  {alternatives.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label>Select an alternative</Label>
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
                    </div>
                  )}

                  <RefinementActionBar
                    channel="email"
                    disabled={isGenerating}
                    activeAction={activeAction}
                    hasBody={Boolean(currentBody.trim())}
                    hasSubject={Boolean(currentSubject.trim())}
                    onRefine={(action) => void runGenerateOrRefine(action)}
                  />

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="composer-subject">Subject *</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => void copy(currentSubject, "copy-subject", "Subject copied")}
                      >
                        {copiedKey === "copy-subject" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKey === "copy-subject" ? "Copied" : "Copy Subject"}
                      </Button>
                    </div>
                    <Input
                      id="composer-subject"
                      placeholder="Subject line"
                      {...register("subject", {
                        onChange: () => {
                          setHasManualEdits(true);
                          setGmailUrlWarning(null);
                          setComposerState("editing");
                        },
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
                        onClick={() => void copy(currentBody, "copy-body", "Email body copied")}
                      >
                        {copiedKey === "copy-body" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKey === "copy-body" ? "Copied" : "Copy Email Body"}
                      </Button>
                    </div>
                    <Textarea
                      id="composer-body"
                      rows={11}
                      className="font-mono text-[13px] leading-relaxed"
                      {...register("body", {
                        onChange: () => {
                          setHasManualEdits(true);
                          setGmailUrlWarning(null);
                          setComposerState("editing");
                        },
                      })}
                    />
                    <FormFieldError message={errors.body?.message} />
                  </div>

                  {gmailUrlWarning && (
                    <Alert className="border-amber-500/35 bg-amber-500/10 text-amber-100">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                      <AlertTitle className="text-amber-100">Gmail URL limit reached</AlertTitle>
                      <AlertDescription className="text-amber-200/90">
                        {gmailUrlWarning}
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <p className="text-xs text-muted-foreground">
                      Mitraa does not send emails automatically. Review, copy, or open in Gmail to send manually.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void copy(currentRecipient.trim(), "footer-to", "Recipient email copied")
                        }
                        disabled={!currentRecipient.trim()}
                      >
                        {copiedKey === "footer-to" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        Copy Recipient Email
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void copy(ccList.join(", "), "footer-cc", "CC copied")}
                        disabled={ccList.length === 0}
                      >
                        {copiedKey === "footer-cc" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        Copy CC
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void copy(bccList.join(", "), "footer-bcc", "BCC copied")}
                        disabled={bccList.length === 0}
                      >
                        {copiedKey === "footer-bcc" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        Copy BCC
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCopyCompleteEmail}
                        disabled={!currentSubject.trim() && !currentBody.trim()}
                      >
                        {copiedKey === "complete-email" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Complete Email
                      </Button>
                      {platform === "gmail" && (
                        <Button
                          type="button"
                          onClick={handleOpenInGmail}
                          disabled={!currentSubject.trim() && !currentBody.trim()}
                        >
                          <ExternalLink className="h-4 w-4" />
                          Open in Gmail
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Parallel Suggested Referral Contacts + LinkedIn + Company Lookup */}
        <div className="space-y-6 h-fit">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Users className="h-4 w-4 text-primary" />
                    Suggested Referral Contacts
                  </CardTitle>
                  <CardDescription>
                    Matching contacts from your saved referrals for{" "}
                    {searchedCompanyLabel || activeCompany || "the target company"}. Select To, CC, or BCC explicitly.
                  </CardDescription>
                </div>
                {activeCompany && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs shrink-0"
                    disabled={isDiscoveringReferrals}
                    onClick={() =>
                      void runReferralDiscovery(
                        activeCompany,
                        activeRole,
                        selectedJobId || undefined,
                      )
                    }
                  >
                    {isDiscoveringReferrals ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    Find
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {isDiscoveringReferrals ? (
                <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  Searching matching referral contacts…
                </div>
              ) : referralError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <AlertDescription>{referralError}</AlertDescription>
                    {activeCompany && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() =>
                          void runReferralDiscovery(
                            activeCompany,
                            activeRole,
                            selectedJobId || undefined,
                          )
                        }
                      >
                        Retry Referral Lookup
                      </Button>
                    )}
                  </div>
                </Alert>
              ) : !hasSearchedReferrals ? (
                <EmptyState
                  icon={Mail}
                  title="Ready to match referrals"
                  description="Select a job or company and click Generate Mail to discover matching referral contacts alongside your email draft."
                />
              ) : referralSuggestions.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No matching referrals found"
                  description={
                    searchedCompanyLabel
                      ? `No saved referral contacts matched ${searchedCompanyLabel}. You can still send via company contact email or add a referral.`
                      : "Add referral contacts to get company suggestions here."
                  }
                  action={
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/referrals">Manage Referrals</Link>
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {referralSuggestions.map((contact) => {
                    const assigned = getEmailAssignmentField(contact.email, {
                      to: currentRecipient,
                      cc: ccInput,
                      bcc: bccInput,
                    });
                    const contactLinkedIn = getSafeLinkedInProfileUrl(contact.linkedinUrl);
                    const canShowLinkedInActions = Boolean(userLinkedInUrl && contactLinkedIn);

                    return (
                      <div
                        key={contact.id}
                        className="rounded-lg border border-border bg-[#111114] p-3.5 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-foreground truncate">{contact.name}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {contact.designation
                                ? `${contact.designation} · ${contact.company}`
                                : contact.company}
                            </p>
                          </div>
                          <Badge
                            variant={contact.matchType === "exact_company" ? "success" : "secondary"}
                            className="text-[10px]"
                          >
                            {contact.matchType === "exact_company"
                              ? "Exact company match"
                              : "Company match"}
                          </Badge>
                        </div>

                        {contact.email ? (
                          <p className="font-mono text-[11px] text-orange-300 truncate">
                            {contact.email}
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">
                            No email saved for this contact.
                          </p>
                        )}

                        {contactLinkedIn && (
                          <p className="text-[11px] text-sky-300 truncate">{contactLinkedIn}</p>
                        )}

                        {contact.email && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {(["to", "cc", "bcc"] as const).map((field) => (
                              <Button
                                key={field}
                                type="button"
                                size="sm"
                                variant={assigned === field ? "default" : "outline"}
                                className="h-6 px-2.5 text-[10px] uppercase"
                                onClick={() => handleAssignContactEmail(contact.email!, field)}
                              >
                                {assigned === field ? `✓ ${field}` : `+ ${field}`}
                              </Button>
                            ))}
                          </div>
                        )}

                        {canShowLinkedInActions && contactLinkedIn && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[10px]"
                              asChild
                            >
                              <a
                                href={contactLinkedIn}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Linkedin className="h-3 w-3" />
                                Open LinkedIn Profile
                              </a>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[10px]"
                              onClick={() =>
                                void copy(
                                  buildLinkedInReferralNote({
                                    contactName: contact.name,
                                    company: contact.company,
                                    role: activeRole,
                                    candidateName,
                                  }),
                                  `li-msg-${contact.id}`,
                                  "LinkedIn message copied — paste it manually on their profile",
                                )
                              }
                            >
                              {copiedKey === `li-msg-${contact.id}` ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              Copy LinkedIn Message
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {!userLinkedInUrl && (
                    <p className="text-[11px] text-muted-foreground">
                      Tip: Save your own LinkedIn URL in{" "}
                      <Link href="/profile" className="text-primary hover:underline">
                        Career Profile
                      </Link>{" "}
                      to unlock quick LinkedIn profile &amp; message actions here.
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <ContactDiscoveryPanel
            company={activeCompany}
            jobId={selectedJobId || undefined}
            jobUrl={selectedJob?.jobUrl ?? null}
            onSelectRecipient={(email, mode) => {
              const updated = assignEmailToField({
                email,
                targetField: mode,
                to: currentRecipient,
                cc: ccInput,
                bcc: bccInput,
              });
              if (mode === "to") {
                manualRecipientEmailRef.current = true;
              }
              setValue("recipientEmail", updated.to, { shouldValidate: false });
              setCcInput(updated.cc);
              setBccInput(updated.bcc);
              setGmailUrlWarning(null);
              toast.success(`Added ${email} to ${mode.toUpperCase()}.`);
            }}
          />
        </div>
      </div>
    </div>
  );
}
