"use client";

import type {
  EmailOutreachMode,
  JobDTO,
  OutreachPurpose,
  OutreachTone,
  StrategyExecutionSnapshot,
} from "@applyflow/shared";
import {
  AlertCircle,
  ArrowUpRight,
  Briefcase,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { OUTREACH_TONE_OPTIONS } from "@/components/features/emails/outreach-controls";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type EmailPlatform = "gmail" | "other";

export const EMAIL_LENGTH_OPTIONS: ReadonlyArray<{ value: EmailOutreachMode; label: string }> = [
  { value: "standard", label: "Standard" },
  { value: "short", label: "Concise" },
  { value: "project_focused", label: "Project" },
];

interface EmailGenerationInputPanelProps {
  platform: EmailPlatform;
  onPlatformChange: (value: EmailPlatform) => void;
  purpose: OutreachPurpose;
  onPurposeChange: (value: OutreachPurpose) => void;
  purposeOptions: ReadonlyArray<{ value: OutreachPurpose; label: string }>;
  selectedJobId: string;
  onJobSelectionChange: (value: string) => void;
  jobs: JobDTO[];
  selectedJob?: JobDTO;
  isLoadingJobDetail: boolean;
  isErrorJobDetail: boolean;
  companyOverride: string;
  onCompanyChange: (value: string) => void;
  roleOverride: string;
  onRoleChange: (value: string) => void;
  recipientName: string;
  onRecipientNameChange: (value: string) => void;
  outreachTone: OutreachTone;
  onToneChange: (value: OutreachTone) => void;
  emailLength: EmailOutreachMode;
  onEmailLengthChange: (value: EmailOutreachMode) => void;
  customInstruction: string;
  onCustomInstructionChange: (value: string) => void;
  isGenerating: boolean;
  hasGeneratedContent: boolean;
  execution: StrategyExecutionSnapshot | null;
  aiFeedback: string | null;
  onGenerate: () => void;
  onRetry: () => void;
}

export function EmailGenerationInputPanel({
  platform,
  onPlatformChange,
  purpose,
  onPurposeChange,
  purposeOptions,
  selectedJobId,
  onJobSelectionChange,
  jobs,
  selectedJob,
  isLoadingJobDetail,
  isErrorJobDetail,
  companyOverride,
  onCompanyChange,
  roleOverride,
  onRoleChange,
  recipientName,
  onRecipientNameChange,
  outreachTone,
  onToneChange,
  emailLength,
  onEmailLengthChange,
  customInstruction,
  onCustomInstructionChange,
  isGenerating,
  hasGeneratedContent,
  execution,
  aiFeedback,
  onGenerate,
  onRetry,
}: EmailGenerationInputPanelProps) {
  const isStrategyRunning = execution?.status === "running";
  const isBusy = isGenerating || isStrategyRunning;
  const activeToneOption = OUTREACH_TONE_OPTIONS.find((opt) => opt.value === outreachTone);

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">Application Setup</CardTitle>
          {execution?.status === "failed" && (
            <Badge variant="destructive" className="text-[10px]">
              Failed
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        {/* Section 1: Selected Job */}
        <div className="space-y-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Selected Job
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="composer-linked-job" className="text-xs">
              Job application
            </Label>
            <Select value={selectedJobId || "none"} onValueChange={onJobSelectionChange}>
              <SelectTrigger id="composer-linked-job" aria-label="Linked job" className="text-xs">
                <SelectValue placeholder="Choose a saved job" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No linked job (manual)</SelectItem>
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

          {selectedJobId && isLoadingJobDetail && (
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[11px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 text-primary motion-safe:animate-spin" />
              Loading job details…
            </div>
          )}

          {selectedJobId && isErrorJobDetail && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <AlertDescription className="text-xs">
                Could not load the selected job.
              </AlertDescription>
            </Alert>
          )}

          {selectedJob && (
            <div className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">{selectedJob.role}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{selectedJob.company}</p>
                </div>
                <Link
                  href={`/jobs/${selectedJob.id}`}
                  className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
                  title="Open job details"
                >
                  View
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
              {(selectedJob.location || selectedJob.employmentType) && (
                <p className="text-[11px] text-muted-foreground truncate">
                  {[selectedJob.location, selectedJob.employmentType].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          )}

          {!selectedJob && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
              <div className="space-y-1">
                <Label htmlFor="composer-company" className="text-xs">
                  Company
                </Label>
                <Input
                  id="composer-company"
                  value={companyOverride}
                  onChange={(e) => onCompanyChange(e.target.value)}
                  placeholder="e.g., Linear"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="composer-role" className="text-xs">
                  Role title
                </Label>
                <Input
                  id="composer-role"
                  value={roleOverride}
                  onChange={(e) => onRoleChange(e.target.value)}
                  placeholder="e.g., Full-Stack Engineer"
                  className="h-8 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        <Separator />

        {/* Section 2: Email Preferences */}
        <div className="space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Email Preferences
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="composer-purpose" className="text-xs">
              Purpose
            </Label>
            <Select value={purpose} onValueChange={(v) => onPurposeChange(v as OutreachPurpose)}>
              <SelectTrigger id="composer-purpose" aria-label="Outreach type" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {purposeOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="composer-tone" className="text-xs">
              Tone
            </Label>
            <Select
              value={outreachTone}
              onValueChange={(v) => onToneChange(v as OutreachTone)}
            >
              <SelectTrigger id="composer-tone" aria-label="Writing tone" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OUTREACH_TONE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeToneOption && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                {activeToneOption.description}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Length</Label>
            <div
              className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1"
              role="group"
              aria-label="Email length"
            >
              {EMAIL_LENGTH_OPTIONS.map((opt) => {
                const active = emailLength === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onEmailLengthChange(opt.value)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                      active
                        ? "bg-card text-foreground shadow-sm border border-border"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            <div className="space-y-1">
              <Label htmlFor="composer-platform" className="text-xs">
                Destination
              </Label>
              <Select value={platform} onValueChange={(v) => onPlatformChange(v as EmailPlatform)}>
                <SelectTrigger id="composer-platform" aria-label="Email platform" className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gmail">Gmail (Web Compose)</SelectItem>
                  <SelectItem value="other">Other Email Client</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="composer-recipient-name" className="text-xs">
                Recipient name (optional)
              </Label>
              <Input
                id="composer-recipient-name"
                value={recipientName}
                onChange={(e) => onRecipientNameChange(e.target.value)}
                placeholder="e.g., Hiring Manager"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="composer-instruction" className="text-xs">
              Additional instructions
            </Label>
            <Textarea
              id="composer-instruction"
              rows={2}
              value={customInstruction}
              onChange={(e) => onCustomInstructionChange(e.target.value)}
              placeholder="Optional focus (e.g., highlight backend scalability)"
              maxLength={420}
              className="min-h-[60px] resize-none text-xs"
            />
          </div>
        </div>

        <Separator />

        {/* Primary Action */}
        <div className="space-y-2">
          <Button type="button" className="w-full" onClick={onGenerate} disabled={isBusy}>
            {isBusy ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
            ) : hasGeneratedContent ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {isBusy
              ? "Generating…"
              : hasGeneratedContent
                ? "Regenerate"
                : "Generate Mail"}
          </Button>
          {!selectedJob && (
            <p className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Briefcase className="h-3 w-3 shrink-0" />
              Link a saved job above to run the full AI Workflow.
            </p>
          )}
        </div>

        {aiFeedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
              <AlertDescription className="text-xs">{aiFeedback}</AlertDescription>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={isBusy}
                onClick={onRetry}
              >
                Retry
              </Button>
            </div>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
