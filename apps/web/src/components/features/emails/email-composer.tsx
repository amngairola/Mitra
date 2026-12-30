"use client";

import {
  JOB_STATUS_VALUES,
  type ApproveStrategyRequest,
  type EmailOutreachMode,
  type EmailProvider,
  type GenerateOutreachResponse,
  type JobStatus,
  type OutreachAction,
  type OutreachAlternativeDTO,
  type OutreachPurpose,
  type OutreachTone,
  type ReferralSuggestionDTO,
} from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  PauseCircle,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { ComposerReferralsSection } from "@/components/features/emails/composer-referrals-section";
import {
  EmailGenerationInputPanel,
  type EmailPlatform,
} from "@/components/features/emails/email-generation-input-panel";
import {
  EmailProviderBadge,
  mapOutreachToneToTemplateTone,
  RefinementActionBar,
} from "@/components/features/emails/outreach-controls";
import { StrategyExecutionTree } from "@/components/features/emails/strategy-execution-tree";
import { EmptyState } from "@/components/shared/empty-state";
import { FormFieldError } from "@/components/shared/form-field-error";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { useJob, useJobs } from "@/hooks/use-jobs";
import { useGenerateOutreach } from "@/hooks/use-outreach";
import { useProfile } from "@/hooks/use-profile";
import {
  useStrategyAgentSession,
  useStrategyExecutions,
} from "@/hooks/use-strategy";
import { ApiClientError } from "@/lib/api-client";
import {
  assignEmailToField,
  buildGmailComposeUrl,
  formatCompleteEmailForCopy,
  getEmailAssignmentField,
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
import { cn } from "@/lib/utils";
import { referralsService } from "@/services/referrals.service";
import type { EmailTone } from "@/types";

const COMPOSER_DRAFT_STORAGE_KEY = "applyflow_composer_draft";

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

function buildLengthAwareInstruction(
  baseInstruction: string,
  emailLength: EmailOutreachMode,
): string | undefined {
  const parts: string[] = [];
  if (emailLength === "short") {
    parts.push("Length preference: concise (70-100 words max).");
  } else if (emailLength === "project_focused") {
    parts.push("Focus strongly on the top matched engineering project and live architecture.");
  }
  const clean = baseInstruction.trim();
  if (clean) parts.push(clean);
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export function EmailComposerView() {
  const searchParams = useSearchParams();
  const jobIdFromQuery = searchParams.get("jobId");
  const executionIdFromQuery = searchParams.get("executionId");
  const { isGuest, guardGuestAction } = useGuestGuard();

  const jobsQuery = useJobs({ limit: 100 });
  const profileQuery = useProfile();
  const generateOutreach = useGenerateOutreach();
  const { copiedKey, copy } = useCopyToClipboard();

  const [platform, setPlatform] = useState<EmailPlatform>("gmail");
  const [selectedJobId, setSelectedJobId] = useState<string>(jobIdFromQuery ?? "");
  const selectedJobDetailQuery = useJob(selectedJobId);
  const strategyHistoryQuery = useStrategyExecutions(selectedJobId || undefined);

  const strategySession = useStrategyAgentSession();
  const {
    execution,
    streamedSubject,
    streamedEmailBody,
    streamProvider,
    isStreaming,
    connectionState,
    streamError,
    startStrategy,
    isStarting,
    attachToExecution,
    reconnectStream,
    clearExecution,
    approveStrategy,
    isApproving,
    regenerateEmail: regenerateStrategyEmail,
    isRegeneratingEmail,
  } = strategySession;

  const [composerState, setComposerState] = useState<EmailComposerState>("initial");
  const [purpose, setPurpose] = useState<OutreachPurpose>(
    jobIdFromQuery ? "job_application" : "startup_cold_email",
  );
  const [outreachTone, setOutreachTone] = useState<OutreachTone>("professional_direct");
  const [emailLength, setEmailLength] = useState<EmailOutreachMode>("standard");
  const [companyOverride, setCompanyOverride] = useState("");
  const [roleOverride, setRoleOverride] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [ccInput, setCcInput] = useState("");
  const [bccInput, setBccInput] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [customInstruction, setCustomInstruction] = useState("");
  const [generatedMeta, setGeneratedMeta] = useState<GenerateOutreachResponse["contextSummary"] | null>(
    null,
  );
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
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [updateJobStatus, setUpdateJobStatus] = useState<JobStatus>("READY_TO_APPLY");

  const [tabletTreeOpen, setTabletTreeOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"inputs" | "tree" | "composer">("composer");
  const [rightBottomTab, setRightBottomTab] = useState<"referrals" | "contacts">("referrals");

  const [isDiscoveringReferrals, setIsDiscoveringReferrals] = useState(false);
  const [hasSearchedReferrals, setHasSearchedReferrals] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralSuggestions, setReferralSuggestions] = useState<ReferralSuggestionDTO[]>([]);
  const [searchedCompanyLabel, setSearchedCompanyLabel] = useState("");

  const restoredDraftRef = useRef(false);
  const seededGuestSampleRef = useRef(false);
  const manualRecipientEmailRef = useRef(false);
  const manualRecipientNameRef = useRef(false);
  const hasManualEditsRef = useRef(false);
  const lastSyncedJobIdRef = useRef<string | null>(null);
  const attachedExecutionRef = useRef<string | null>(null);
  const appliedExecutionDraftRef = useRef<string | null>(null);
  const startSubmitLockRef = useRef(false);

  hasManualEditsRef.current = hasManualEdits;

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

  const currentRecipient = watch("recipientEmail");
  const currentBody = watch("body");
  const currentSubject = watch("subject");

  useEffect(() => {
    if (
      !isGuest ||
      seededGuestSampleRef.current ||
      hasRestoredDraft ||
      alternatives.length > 0 ||
      execution
    ) {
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
  }, [isGuest, hasRestoredDraft, alternatives.length, execution, setValue]);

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
        setHasManualEdits(true);
        setComposerState("editing");
      }
      if (saved.tone) setValue("tone", saved.tone);
    } catch {
      // Ignore malformed draft
    }
  }, [setValue]);

  useEffect(() => {
    if (jobIdFromQuery && jobIdFromQuery !== selectedJobId) {
      setSelectedJobId(jobIdFromQuery);
      setPurpose("job_application");
    }
  }, [jobIdFromQuery, selectedJobId]);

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

  useEffect(() => {
    if (isGuest) return;
    if (executionIdFromQuery && attachedExecutionRef.current !== executionIdFromQuery) {
      attachedExecutionRef.current = executionIdFromQuery;
      void attachToExecution(executionIdFromQuery).catch(() => undefined);
      return;
    }
    if (!selectedJobId || !strategyHistoryQuery.data?.length) return;
    const latest = strategyHistoryQuery.data[0];
    if (!latest) return;
    if (execution?.jobId === selectedJobId) return;
    if (attachedExecutionRef.current === latest.id) return;
    attachedExecutionRef.current = latest.id;
    void attachToExecution(latest.id).catch(() => undefined);
  }, [
    attachToExecution,
    execution?.jobId,
    executionIdFromQuery,
    isGuest,
    selectedJobId,
    strategyHistoryQuery.data,
  ]);

  useEffect(() => {
    if (!execution || !isStreaming || hasManualEditsRef.current) return;
    if (streamedSubject && streamedSubject !== currentSubject) {
      setValue("subject", streamedSubject, { shouldValidate: false });
    }
    if (streamedEmailBody && streamedEmailBody !== currentBody) {
      setValue("body", streamedEmailBody, { shouldValidate: false });
    }
  }, [
    currentBody,
    currentSubject,
    execution,
    isStreaming,
    setValue,
    streamedEmailBody,
    streamedSubject,
  ]);

  // Preserve manual edits: background SSE snapshots update workflow metadata & referrals,
  // never overwriting subject/body/recipients once user has edited them.
  useEffect(() => {
    if (!execution) return;

    const draftKey = `${execution.id}:${execution.emailDraft?.subject ?? ""}:${execution.emailDraft?.body ?? ""}:${execution.status}`;

    if (execution.emailDraft) {
      setGeneratedProvider(
        execution.emailDraft.provider === "gemini" ? "gemini" : "qwen",
      );
    }
    if (execution.finalReview) {
      setGeneratedWarnings(execution.finalReview.factualityWarnings ?? []);
      setUpdateJobStatus(execution.finalReview.recommendedApplicationStatus);
    }

    const referralStep = execution.steps.find((s) => s.step === "referral_discovery");
    if (referralStep?.status === "completed") {
      setReferralSuggestions(
        execution.referrals.map((r) => ({
          id: r.id,
          name: r.name,
          company: r.company,
          designation: r.designation,
          email: r.email,
          linkedinUrl: r.linkedinUrl,
          notes: r.relationship,
          sourceType: "MANUAL",
          matchType: r.matchPriority === "exact_company" ? "exact_company" : "company_match",
          matchReasons: [r.matchReason],
          score: r.matchPriority === "exact_company" ? 120 : 65,
        })),
      );
      setHasSearchedReferrals(true);
      setSearchedCompanyLabel(execution.company);
      setReferralError(null);
    } else if (referralStep?.status === "failed") {
      setHasSearchedReferrals(true);
      setReferralError(
        referralStep.error ?? "Referral lookup could not complete; your email draft is unaffected.",
      );
    }

    if (appliedExecutionDraftRef.current === draftKey) return;
    if (hasManualEditsRef.current) return;

    const nextSubject =
      execution.finalReview?.subject ?? execution.emailDraft?.subject ?? "";
    const nextBody =
      execution.finalReview?.body ?? execution.emailDraft?.body ?? "";

    if (nextSubject || nextBody) {
      appliedExecutionDraftRef.current = draftKey;
      if (nextSubject) setValue("subject", nextSubject, { shouldValidate: false });
      if (nextBody) setValue("body", nextBody, { shouldValidate: false });
      if (
        execution.finalReview?.recipientEmail &&
        !manualRecipientEmailRef.current &&
        !currentRecipient.trim()
      ) {
        setValue("recipientEmail", execution.finalReview.recipientEmail, {
          shouldValidate: false,
        });
      }
      if (execution.finalReview?.ccEmails.length && !ccInput.trim()) {
        setCcInput(execution.finalReview.ccEmails.join(", "));
        setShowCcBcc(true);
      }
      if (execution.finalReview?.bccEmails.length && !bccInput.trim()) {
        setBccInput(execution.finalReview.bccEmails.join(", "));
        setShowCcBcc(true);
      }
      setComposerState("generated");
    }
  }, [bccInput, ccInput, currentRecipient, execution, setValue]);

  const handleJobSelectionChange = (value: string) => {
    const nextId = value === "none" ? "" : value;
    setSelectedJobId(nextId);
    lastSyncedJobIdRef.current = null;
    attachedExecutionRef.current = null;
    appliedExecutionDraftRef.current = null;
    clearExecution();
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

  const startStrategyRun = async () => {
    if (guardGuestAction("Generating personalized AI outreach")) return;
    if (!selectedJobId) return;
    if (startSubmitLockRef.current || isStarting || isStreaming) return;
    startSubmitLockRef.current = true;

    setAiFeedback(null);
    setGmailUrlWarning(null);
    setPendingOverwrite(null);
    setAlternatives([]);
    setSelectedAltId(null);
    setHasManualEdits(false);
    hasManualEditsRef.current = false;
    appliedExecutionDraftRef.current = null;
    setComposerState("generating");

    try {
      const started = await startStrategy({
        jobId: selectedJobId,
        tone: outreachTone,
        purpose,
        customInstruction: buildLengthAwareInstruction(customInstruction, emailLength),
        forceNew: Boolean(execution),
      });
      attachedExecutionRef.current = started.id;
      if (typeof window !== "undefined") {
        const nextParams = new URLSearchParams(window.location.search);
        nextParams.set("jobId", selectedJobId);
        nextParams.set("executionId", started.id);
        window.history.replaceState(null, "", `?${nextParams.toString()}`);
      }
      setMobileTab("composer");
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to start email generation right now. Please try again.";
      setAiFeedback(message);
      setComposerState(hasManualEdits || hasRestoredDraft ? "editing" : "error");
      toast.error(message);
    } finally {
      startSubmitLockRef.current = false;
    }
  };

  const runNonJobGenerateOrRefine = async (
    action: OutreachAction,
    options?: { parallelReferralDiscovery?: boolean },
  ) => {
    if (guardGuestAction("Generating personalized AI outreach")) return;

    if (selectedJobId && execution && action !== "generate") {
      setAiFeedback(null);
      setActiveAction(action);
      try {
        const updated = await regenerateStrategyEmail({
          executionId: execution.id,
          input: {
            tone: outreachTone,
            action,
            customInstruction: buildLengthAwareInstruction(customInstruction, emailLength),
          },
        });
        if (updated.emailDraft) {
          setValue("subject", updated.emailDraft.subject, { shouldValidate: false });
          if (action !== "improve_subject") {
            setValue("body", updated.emailDraft.body, { shouldValidate: false });
          }
          setHasManualEdits(false);
          hasManualEditsRef.current = false;
        }
        toast.success(`Updated draft (${action.replace(/_/g, " ")}).`);
      } catch (error) {
        const message =
          error instanceof ApiClientError
            ? error.message
            : "Could not refine email right now. Your existing draft was preserved.";
        setAiFeedback(message);
        toast.error(message);
      } finally {
        setActiveAction(null);
      }
      return;
    }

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
          mode: emailLength,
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
          setShowCcBcc(true);
        }
        if (result.bccEmails?.length && !bccInput.trim()) {
          setBccInput(result.bccEmails.join(", "));
          setShowCcBcc(true);
        }

        const first = result.alternatives[0];
        if (first) {
          setSelectedAltId(first.id);
          setValue("subject", first.subject ?? "", { shouldValidate: false });
          if (action !== "improve_subject") {
            setValue("body", first.body, { shouldValidate: false });
          }
          setHasManualEdits(false);
          hasManualEditsRef.current = false;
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
    const run = () => {
      if (selectedJobId) {
        void startStrategyRun();
      } else {
        void runNonJobGenerateOrRefine("generate", { parallelReferralDiscovery: true });
      }
    };

    if (hasManualEdits && (currentBody.trim() || currentSubject.trim())) {
      applyDraftOverwrite("Regenerating will replace your current edits.", run);
      return;
    }
    run();
  };

  const selectAlternative = (alt: OutreachAlternativeDTO) => {
    if (alt.id === selectedAltId) return;
    applyDraftOverwrite("Switching alternatives will replace your current edits.", () => {
      setSelectedAltId(alt.id);
      setValue("subject", alt.subject ?? "", { shouldValidate: false });
      setValue("body", alt.body, { shouldValidate: false });
      setHasManualEdits(false);
      hasManualEditsRef.current = false;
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
    if (updated.cc.trim() || updated.bcc.trim()) {
      setShowCcBcc(true);
    }
    setGmailUrlWarning(null);

    if (nextAction === "remove") {
      toast.info(`Removed ${email} from recipients.`);
    } else {
      toast.success(`Added ${email} to ${nextAction.toUpperCase()}.`);
    }
  };

  const handleApproveDecision = async (decision: ApproveStrategyRequest["decision"]) => {
    if (!execution) return;
    if (guardGuestAction("Approving and saving application strategy")) return;

    try {
      const updated = await approveStrategy({
        executionId: execution.id,
        input: {
          decision,
          recipientEmail: currentRecipient.trim(),
          ccEmails: parseEmailList(ccInput),
          bccEmails: parseEmailList(bccInput),
          subject: currentSubject.trim() || execution.emailDraft?.subject,
          body: currentBody.trim() || execution.emailDraft?.body,
          updateJobStatus: decision === "approve" ? updateJobStatus : undefined,
          reviewerNotes: reviewerNotes.trim() || undefined,
        },
      });
      toast.success(
        updated.status === "completed"
          ? "Strategy approved and job status updated!"
          : "Strategy marked for revision.",
      );
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : "Could not record approval decision.",
      );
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
        "Your email is too long to fit safely in a Gmail Compose URL. Use the Copy buttons below and paste it directly into Gmail.";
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

  const isGenerating =
    generateOutreach.isPending || isStarting || isStreaming || isRegeneratingEmail;

  const hasStrategyDraft = Boolean(
    execution &&
      (isStreaming ||
        streamedEmailBody ||
        streamedSubject ||
        execution.emailDraft ||
        execution.finalReview),
  );

  const showEditor =
    hasStrategyDraft ||
    shouldShowEmailEditor({
      state: composerState,
      hasGeneratedDraft: alternatives.length > 0,
      hasRestoredDraft,
    });

  const ccList = parseEmailList(ccInput);
  const bccList = parseEmailList(bccInput);
  const toList = parseEmailList(currentRecipient);

  const activeCompany = (companyOverride.trim() || selectedJob?.company || "").trim();
  const activeRole = (roleOverride.trim() || selectedJob?.role || "").trim();
  const alternativeSubjects = execution?.emailDraft?.alternativeSubjectLines ?? [];

  const effectiveProvider: EmailProvider | null = useMemo(() => {
    if (streamProvider === "gemini") return "gemini";
    if (streamProvider === "qwen") return "qwen";
    return generatedProvider;
  }, [generatedProvider, streamProvider]);

  const headerStatus = (() => {
    if (connectionState === "disconnected" && execution?.status === "running") {
      return { label: "Reconnecting", variant: "warning" as const };
    }
    if (isStreaming) return { label: "Streaming", variant: "default" as const };
    if (isStarting || execution?.status === "running") {
      return { label: "Running", variant: "default" as const };
    }
    if (execution?.status === "waiting_approval") {
      return { label: "Waiting for approval", variant: "warning" as const };
    }
    if (execution?.status === "completed") {
      return { label: "Completed", variant: "success" as const };
    }
    if (execution?.status === "failed") {
      return { label: "Failed", variant: "destructive" as const };
    }
    if (showEditor) {
      return { label: "Draft ready", variant: "secondary" as const };
    }
    return { label: "Ready", variant: "outline" as const };
  })();

  const backHref = selectedJob ? `/jobs/${selectedJob.id}` : "/jobs";

  return (
    <div className="space-y-4">
      {/* Compact SaaS Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" asChild>
            <Link
              href={backHref}
              aria-label={selectedJob ? "Back to job details" : "Back to jobs"}
              title={selectedJob ? "Back to job details" : "Back to jobs"}
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                Compose Application Email
              </h1>
              <Badge variant={headerStatus.variant} className="text-[10px]">
                {headerStatus.label}
              </Badge>
            </div>
            {(activeRole || activeCompany) && (
              <p className="truncate text-xs text-muted-foreground">
                {[activeRole, activeCompany].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {showEditor && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={handleCopyCompleteEmail}
                disabled={!currentSubject.trim() && !currentBody.trim()}
              >
                {copiedKey === "complete-email" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy Email
              </Button>
              {platform === "gmail" && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={handleOpenInGmail}
                  disabled={!currentSubject.trim() && !currentBody.trim()}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in Gmail
                </Button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Mobile View Switcher (< md) */}
      <div className="md:hidden">
        <Tabs
          value={mobileTab}
          onValueChange={(v) => setMobileTab(v as "inputs" | "tree" | "composer")}
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="inputs" className="text-xs">
              Inputs
            </TabsTrigger>
            <TabsTrigger value="tree" className="text-xs">
              AI Workflow
              {isStreaming && (
                <span className="ml-1 h-1.5 w-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
              )}
            </TabsTrigger>
            <TabsTrigger value="composer" className="text-xs">
              Composer
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Tablet Collapsible AI Workflow Toggle (md to lg) */}
      <div className="hidden md:block lg:hidden rounded-lg border border-border bg-card">
        <button
          type="button"
          onClick={() => setTabletTreeOpen((v) => !v)}
          aria-expanded={tabletTreeOpen}
          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium cursor-pointer hover:bg-muted/40 transition-colors rounded-lg"
        >
          <span className="flex items-center gap-2">
            <span>AI Workflow</span>
            <Badge variant={headerStatus.variant} className="text-[10px]">
              {headerStatus.label}
            </Badge>
          </span>
          {tabletTreeOpen ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      </div>

      {/* Balanced 3-Column Responsive SaaS Workspace */}
      <div className="grid grid-cols-1 md:grid-cols-[265px_minmax(0,1fr)] lg:grid-cols-[260px_295px_minmax(0,1fr)] xl:grid-cols-[275px_320px_minmax(0,1fr)] gap-4 items-start">
        {/* Left: Compact User Input */}
        <div
          className={cn(
            "min-w-0",
            mobileTab !== "inputs" && "hidden md:block",
          )}
        >
          <EmailGenerationInputPanel
            platform={platform}
            onPlatformChange={setPlatform}
            purpose={purpose}
            onPurposeChange={setPurpose}
            purposeOptions={PURPOSE_OPTIONS}
            selectedJobId={selectedJobId}
            onJobSelectionChange={handleJobSelectionChange}
            jobs={jobs}
            selectedJob={selectedJob}
            isLoadingJobDetail={selectedJobDetailQuery.isLoading}
            isErrorJobDetail={selectedJobDetailQuery.isError}
            companyOverride={companyOverride}
            onCompanyChange={setCompanyOverride}
            roleOverride={roleOverride}
            onRoleChange={setRoleOverride}
            recipientName={recipientName}
            onRecipientNameChange={(val) => {
              manualRecipientNameRef.current = true;
              setRecipientName(val);
            }}
            outreachTone={outreachTone}
            onToneChange={handleOutreachToneChange}
            emailLength={emailLength}
            onEmailLengthChange={setEmailLength}
            customInstruction={customInstruction}
            onCustomInstructionChange={setCustomInstruction}
            isGenerating={isGenerating}
            hasGeneratedContent={Boolean(execution || alternatives.length > 0)}
            execution={execution}
            aiFeedback={aiFeedback}
            onGenerate={handleGenerate}
            onRetry={() => {
              if (selectedJobId) {
                void startStrategyRun();
              } else {
                void runNonJobGenerateOrRefine("generate", { parallelReferralDiscovery: false });
              }
            }}
          />
        </div>

        {/* Center: AI Workflow Execution Tree */}
        <div
          className={cn(
            "min-w-0 md:col-span-2 md:-order-1 lg:order-none lg:col-span-1 lg:sticky lg:top-16",
            mobileTab !== "tree" && "hidden",
            tabletTreeOpen ? "md:block" : "md:hidden lg:block",
          )}
        >
          <StrategyExecutionTree
            execution={execution}
            connectionState={connectionState}
            streamError={streamError}
            hasLinkedJob={Boolean(selectedJobId)}
            onReconnect={execution ? () => void reconnectStream(execution.id) : undefined}
          />
        </div>

        {/* Right: Primary Email Composer Workspace */}
        <div
          className={cn(
            "min-w-0 space-y-4",
            mobileTab !== "composer" && "hidden md:block",
          )}
        >
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-sm font-semibold">Application Draft</CardTitle>
                  {isStreaming && (
                    <Badge variant="default" className="gap-1 text-[10px]">
                      <Loader2 className="h-2.5 w-2.5 motion-safe:animate-spin" />
                      Streaming
                    </Badge>
                  )}
                  {!isStreaming && execution?.status === "waiting_approval" && (
                    <Badge variant="warning" className="gap-1 text-[10px]">
                      <PauseCircle className="h-2.5 w-2.5" />
                      Review Ready
                    </Badge>
                  )}
                  {!isStreaming && execution?.status === "completed" && (
                    <Badge variant="success" className="gap-1 text-[10px]">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      Approved
                    </Badge>
                  )}
                  <EmailProviderBadge provider={effectiveProvider} />
                  {hasManualEdits && (
                    <Badge variant="outline" className="text-[10px]">
                      Edited
                    </Badge>
                  )}
                </div>

                {showEditor && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={handleCopyCompleteEmail}
                      disabled={!currentSubject.trim() && !currentBody.trim()}
                      title="Copy full email with headers"
                    >
                      {copiedKey === "complete-email" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4 pt-0">
              {pendingOverwrite && (
                <Alert className="border-amber-500/35 bg-amber-500/10">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                    <AlertDescription className="text-xs text-foreground">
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

              {!showEditor && (
                <EmptyState
                  icon={Mail}
                  title={isStarting ? "Preparing workflow…" : "Your email draft will appear here"}
                  description={
                    selectedJob
                      ? `Click Generate Mail to analyze ${selectedJob.role} at ${selectedJob.company}, match your profile evidence, find referrals, and stream your email.`
                      : "Select a saved job or fill in company details on the left, then click Generate Mail."
                  }
                />
              )}

              {showEditor && (
                <div className="space-y-4">
                  {selectedJob && (
                    <p className="text-[11px] text-muted-foreground">
                      Auto-populated from saved job: {selectedJob.company} — {selectedJob.role}
                    </p>
                  )}

                  {alternatives.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      {alternatives.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => selectAlternative(alt)}
                          className={cn(
                            "rounded-lg border p-2.5 text-left transition-colors cursor-pointer",
                            selectedAltId === alt.id
                              ? "border-primary bg-primary/10"
                              : "border-border bg-muted/30 hover:border-border/80 hover:bg-muted/50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-medium text-foreground">{alt.label}</span>
                            <Badge variant="secondary" className="text-[10px] py-0 tabular-nums">
                              {alt.wordCount}w
                            </Badge>
                          </div>
                          <p className="line-clamp-2 text-[11px] text-muted-foreground leading-relaxed">
                            {alt.body}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Mail Envelope Header (To / CC / BCC / Subject) */}
                  <div className="rounded-lg border border-border bg-background/60 divide-y divide-border/70">
                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <Label
                        htmlFor="composer-recipient"
                        className="w-14 shrink-0 text-xs text-muted-foreground"
                      >
                        To
                      </Label>
                      <Input
                        id="composer-recipient"
                        type="email"
                        placeholder="hiring@company.com"
                        className="h-7 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
                        {...register("recipientEmail", {
                          onChange: () => {
                            manualRecipientEmailRef.current = true;
                            setHasManualEdits(true);
                            hasManualEditsRef.current = true;
                            setGmailUrlWarning(null);
                          },
                        })}
                      />
                      <div className="flex shrink-0 items-center gap-1.5">
                        {toList.length > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[11px]"
                            onClick={() =>
                              void copy(currentRecipient.trim(), "copy-to", "Recipient copied")
                            }
                            title="Copy recipient email"
                            aria-label="Copy recipient email"
                          >
                            {copiedKey === "copy-to" ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowCcBcc((prev) => !prev)}
                          className="text-[11px] font-medium text-muted-foreground hover:text-foreground px-1 cursor-pointer"
                        >
                          {showCcBcc ? "Hide CC/BCC" : "CC/BCC"}
                        </button>
                      </div>
                    </div>

                    {showCcBcc && (
                      <>
                        <div className="flex items-center gap-2 px-3 py-1.5">
                          <Label
                            htmlFor="composer-cc"
                            className="w-14 shrink-0 text-xs text-muted-foreground"
                          >
                            CC
                          </Label>
                          <Input
                            id="composer-cc"
                            value={ccInput}
                            onChange={(e) => {
                              setCcInput(e.target.value);
                              setHasManualEdits(true);
                              hasManualEditsRef.current = true;
                              setGmailUrlWarning(null);
                            }}
                            placeholder="recruiter@company.com"
                            className="h-7 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
                          />
                          {ccList.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-[11px]"
                              onClick={() =>
                                void copy(ccList.join(", "), "copy-cc", "CC copied")
                              }
                              title="Copy CC recipients"
                              aria-label="Copy CC recipients"
                            >
                              {copiedKey === "copy-cc" ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </Button>
                          )}
                        </div>
                        <div className="flex items-center gap-2 px-3 py-1.5">
                          <Label
                            htmlFor="composer-bcc"
                            className="w-14 shrink-0 text-xs text-muted-foreground"
                          >
                            BCC
                          </Label>
                          <Input
                            id="composer-bcc"
                            value={bccInput}
                            onChange={(e) => {
                              setBccInput(e.target.value);
                              setHasManualEdits(true);
                              hasManualEditsRef.current = true;
                              setGmailUrlWarning(null);
                            }}
                            placeholder="Optional"
                            className="h-7 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
                          />
                          {bccList.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-[11px]"
                              onClick={() =>
                                void copy(bccList.join(", "), "copy-bcc", "BCC copied")
                              }
                              title="Copy BCC recipients"
                              aria-label="Copy BCC recipients"
                            >
                              {copiedKey === "copy-bcc" ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </Button>
                          )}
                        </div>
                      </>
                    )}

                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <Label
                        htmlFor="composer-subject"
                        className="w-14 shrink-0 text-xs text-muted-foreground"
                      >
                        Subject
                      </Label>
                      <Input
                        id="composer-subject"
                        placeholder="Email subject line"
                        className="h-7 border-0 bg-transparent px-1 text-xs font-medium shadow-none focus-visible:ring-0"
                        {...register("subject", {
                          onChange: () => {
                            setHasManualEdits(true);
                            hasManualEditsRef.current = true;
                            setGmailUrlWarning(null);
                            setComposerState("editing");
                          },
                        })}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[11px]"
                        onClick={() =>
                          void copy(currentSubject, "copy-subject", "Subject copied")
                        }
                        title="Copy subject"
                        aria-label="Copy subject"
                      >
                        {copiedKey === "copy-subject" ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  </div>

                  <FormFieldError message={errors.recipientEmail?.message} />
                  <FormFieldError message={errors.subject?.message} />

                  {alternativeSubjects.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Subject ideas:</span>
                      {alternativeSubjects.map((altSub) => (
                        <button
                          key={altSub}
                          type="button"
                          onClick={() => {
                            setValue("subject", altSub, { shouldValidate: false });
                            setHasManualEdits(true);
                            hasManualEditsRef.current = true;
                          }}
                          className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground cursor-pointer transition-colors"
                        >
                          {altSub}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Refinement Actions */}
                  <RefinementActionBar
                    channel="email"
                    disabled={isGenerating}
                    activeAction={activeAction}
                    hasBody={Boolean(currentBody.trim())}
                    hasSubject={Boolean(currentSubject.trim())}
                    onRefine={(action) => void runNonJobGenerateOrRefine(action)}
                  />

                  {/* Comfortable Editorial Body Canvas */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="composer-body" className="text-xs text-muted-foreground">
                        Message body
                      </Label>
                      {isStreaming && (
                        <span className="text-[11px] text-primary">
                          Receiving streamed text…
                        </span>
                      )}
                    </div>
                    <Textarea
                      id="composer-body"
                      rows={13}
                      className="min-h-[300px] resize-y p-3.5 text-sm leading-6 text-foreground"
                      placeholder={
                        isStreaming
                          ? "Streaming tailored email…"
                          : "Your email draft will appear here"
                      }
                      {...register("body", {
                        onChange: () => {
                          setHasManualEdits(true);
                          hasManualEditsRef.current = true;
                          setGmailUrlWarning(null);
                          setComposerState("editing");
                        },
                      })}
                    />
                    <FormFieldError message={errors.body?.message} />
                  </div>

                  {generatedWarnings.length > 0 && (
                    <Alert className="border-amber-500/30 bg-amber-500/10">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                      <AlertTitle className="text-xs font-semibold">Quality Notes</AlertTitle>
                      <AlertDescription className="text-[11px] text-muted-foreground space-y-0.5">
                        {generatedWarnings.slice(0, 3).map((w) => (
                          <p key={w}>• {w}</p>
                        ))}
                      </AlertDescription>
                    </Alert>
                  )}

                  {generatedMeta && generatedMeta.usedProjects.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-muted-foreground">Projects referenced:</span>
                      {generatedMeta.usedProjects.map((name) => (
                        <Badge key={name} variant="secondary" className="text-[10px]">
                          {name}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {generatedOmittedFacts.length > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      Unverified items omitted: {generatedOmittedFacts.slice(0, 2).join("; ")}
                    </p>
                  )}

                  {gmailUrlWarning && (
                    <Alert className="border-amber-500/35 bg-amber-500/10">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                      <AlertTitle className="text-xs">Gmail URL limit reached</AlertTitle>
                      <AlertDescription className="text-xs text-muted-foreground">
                        {gmailUrlWarning}
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Human Approval Gate */}
                  {execution?.finalReview && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Review &amp; Strategy Approval
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Confirm your draft and optionally update the job application status.
                          </p>
                        </div>
                        <Badge
                          variant={
                            execution.finalReview.approvalStatus === "approved"
                              ? "success"
                              : execution.finalReview.approvalStatus === "rejected"
                                ? "destructive"
                                : "warning"
                          }
                          className="text-[10px]"
                        >
                          {execution.finalReview.approvalStatus === "approved"
                            ? "Approved"
                            : execution.finalReview.approvalStatus === "rejected"
                              ? "Revision requested"
                              : "Waiting for approval"}
                        </Badge>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="strategy-job-status" className="text-[11px]">
                            Job status on approval
                          </Label>
                          <Select
                            value={updateJobStatus}
                            onValueChange={(v) => setUpdateJobStatus(v as JobStatus)}
                          >
                            <SelectTrigger id="strategy-job-status" className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {JOB_STATUS_VALUES.map((st) => (
                                <SelectItem key={st} value={st}>
                                  {st.replace(/_/g, " ")}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="strategy-review-notes" className="text-[11px]">
                            Note (optional)
                          </Label>
                          <Input
                            id="strategy-review-notes"
                            value={reviewerNotes}
                            onChange={(e) => setReviewerNotes(e.target.value)}
                            placeholder="e.g., Added referral in CC"
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={isApproving}
                          onClick={() => void handleApproveDecision("reject")}
                        >
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                          Request Changes
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={isApproving}
                          onClick={() => void handleApproveDecision("approve")}
                        >
                          {isApproving ? (
                            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Approve &amp; Save
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Bottom Action Area */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() =>
                          void copy(currentSubject, "copy-subject-footer", "Subject copied")
                        }
                        disabled={!currentSubject.trim()}
                      >
                        {copiedKey === "copy-subject-footer" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Subject
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() =>
                          void copy(currentBody, "copy-body-footer", "Email body copied")
                        }
                        disabled={!currentBody.trim()}
                      >
                        {copiedKey === "copy-body-footer" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Body
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={handleCopyCompleteEmail}
                        disabled={!currentSubject.trim() && !currentBody.trim()}
                      >
                        {copiedKey === "complete-email" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Complete Email
                      </Button>
                    </div>

                    {platform === "gmail" && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={handleOpenInGmail}
                        disabled={!currentSubject.trim() && !currentBody.trim()}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in Gmail Compose
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <ComposerReferralsSection
            referralsTitle="Suggested Referral Contacts"
            activeTab={rightBottomTab}
            onTabChange={setRightBottomTab}
            activeCompany={activeCompany}
            activeRole={activeRole}
            selectedJobId={selectedJobId}
            jobUrl={selectedJob?.jobUrl ?? null}
            searchedCompanyLabel={searchedCompanyLabel}
            isDiscoveringReferrals={isDiscoveringReferrals}
            hasSearchedReferrals={hasSearchedReferrals}
            referralError={referralError}
            referralSuggestions={referralSuggestions}
            currentRecipient={currentRecipient}
            ccInput={ccInput}
            bccInput={bccInput}
            userLinkedInUrl={userLinkedInUrl}
            candidateName={candidateName}
            copiedKey={copiedKey}
            onCopy={copy}
            onFindReferrals={() =>
              void runReferralDiscovery(
                activeCompany,
                activeRole,
                selectedJobId || undefined,
              )
            }
            onAssignContactEmail={handleAssignContactEmail}
            onSelectDiscoveredRecipient={(email, mode) => {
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
              setShowCcBcc(true);
              setGmailUrlWarning(null);
              toast.success(`Added ${email} to ${mode.toUpperCase()}.`);
            }}
          />
        </div>
      </div>
    </div>
  );
}
