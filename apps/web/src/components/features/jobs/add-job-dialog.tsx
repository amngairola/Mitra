"use client";

import {
  JOB_STATUS_VALUES,
  type ExtractedJobData,
  type JobSourceType,
  type JobStatus,
} from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowLeft,
  FileText,
  ImageUp,
  Link2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FileDropzone } from "@/components/shared/file-dropzone";
import { FormFieldError } from "@/components/shared/form-field-error";
import { JOB_STATUS_LABELS } from "@/components/shared/status-badge";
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
import {
  useCreateJob,
  useExtractJobScreenshot,
  useExtractJobText,
  useExtractJobUrl,
} from "@/hooks/use-jobs";
import { ApiClientError } from "@/lib/api-client";

const jobFormSchema = z.object({
  company: z.string().trim().min(1, "Company name is required").max(160),
  role: z.string().trim().min(1, "Role / job title is required").max(200),
  description: z.string().trim().min(1, "Job description is required").max(20000),
  location: z.string().trim().max(200).optional(),
  employmentType: z.string().trim().max(100).optional(),
  experienceLevel: z.string().trim().max(100).optional(),
  salaryRange: z.string().trim().max(120).optional(),
  jobUrl: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || /^https?:\/\/.+/i.test(value),
      "Enter a valid URL starting with http:// or https://",
    ),
  status: z.enum(["SAVED", "READY_TO_APPLY", "APPLIED", "INTERVIEW", "OFFER", "REJECTED", "ARCHIVED"]),
  sourceType: z.enum(["SCREENSHOT", "TEXT", "URL", "MANUAL"]),
});

type JobFormValues = z.infer<typeof jobFormSchema>;

interface AddJobDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddJobDialog({ open, onOpenChange }: AddJobDialogProps) {
  const createJob = useCreateJob();
  const extractText = useExtractJobText();
  const extractScreenshot = useExtractJobScreenshot();
  const extractUrl = useExtractJobUrl();

  const [tab, setTab] = useState<"TEXT" | "SCREENSHOT" | "URL">("TEXT");
  const [step, setStep] = useState<"input" | "review">("input");
  const [pastedText, setPastedText] = useState("");
  const [jobUrlInput, setJobUrlInput] = useState("");
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawExtractedText, setRawExtractedText] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<JobFormValues>({
    resolver: zodResolver(jobFormSchema),
    defaultValues: {
      company: "",
      role: "",
      description: "",
      location: "",
      employmentType: "",
      experienceLevel: "",
      salaryRange: "",
      jobUrl: "",
      status: "SAVED",
      sourceType: "MANUAL",
    },
  });

  useEffect(() => {
    if (!screenshotFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(screenshotFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [screenshotFile]);

  const handleClose = (nextOpen: boolean) => {
    onOpenChange(nextOpen);
    if (!nextOpen) {
      reset();
      setTab("TEXT");
      setStep("input");
      setPastedText("");
      setJobUrlInput("");
      setScreenshotFile(null);
      setRawExtractedText(null);
      setExtractError(null);
    }
  };

  const loadIntoReview = (data: ExtractedJobData) => {
    reset({
      company: data.company,
      role: data.role,
      description: data.description,
      location: data.location,
      employmentType: data.employmentType,
      experienceLevel: data.experienceLevel,
      salaryRange: data.salaryRange,
      jobUrl: data.jobUrl,
      status: "SAVED",
      sourceType: data.sourceType,
    });
    setRawExtractedText(data.rawText || null);
    setExtractError(null);
    setStep("review");
  };

  const handleExtract = async () => {
    setExtractError(null);
    try {
      if (tab === "TEXT") {
        if (pastedText.trim().length < 20) {
          setExtractError("Paste at least 20 characters of job description text.");
          return;
        }
        const extracted = await extractText.mutateAsync(pastedText);
        loadIntoReview(extracted);
        return;
      }

      if (tab === "SCREENSHOT") {
        if (!screenshotFile) {
          setExtractError("Select a PNG, JPG, or WEBP screenshot first.");
          return;
        }
        const extracted = await extractScreenshot.mutateAsync(screenshotFile);
        loadIntoReview(extracted);
        return;
      }

      if (tab === "URL") {
        if (!/^https?:\/\/.+/i.test(jobUrlInput.trim())) {
          setExtractError("Enter a valid public job URL starting with http:// or https://.");
          return;
        }
        const extracted = await extractUrl.mutateAsync(jobUrlInput.trim());
        loadIntoReview(extracted);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setExtractError(error.message);
      } else {
        setExtractError("Extraction failed. You can paste the job description manually instead.");
      }
    }
  };

  const startManualEntry = () => {
    reset({
      company: "",
      role: "",
      description: "",
      location: "",
      employmentType: "",
      experienceLevel: "",
      salaryRange: "",
      jobUrl: jobUrlInput.trim(),
      status: "SAVED",
      sourceType: "MANUAL" as JobSourceType,
    });
    setRawExtractedText(null);
    setExtractError(null);
    setStep("review");
  };

  const onSubmit = async (values: JobFormValues) => {
    try {
      await createJob.mutateAsync({
        company: values.company,
        role: values.role,
        description: values.description,
        location: values.location || null,
        employmentType: values.employmentType || null,
        experienceLevel: values.experienceLevel || null,
        salaryRange: values.salaryRange || null,
        jobUrl: values.jobUrl || null,
        status: values.status,
        sourceType: values.sourceType,
      });
      toast.success("Job saved to your pipeline.");
      handleClose(false);
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save job.");
    }
  };

  const isExtracting =
    extractText.isPending || extractScreenshot.isPending || extractUrl.isPending;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {step === "review" ? "Review & Save Job" : "Add Job Opportunity"}
          </DialogTitle>
          <DialogDescription>
            {step === "review"
              ? "Verify or edit extracted details before saving. Nothing is saved until you confirm."
              : "Extract job details from a pasted description, screenshot (OCR), or public URL."}
          </DialogDescription>
        </DialogHeader>

        {step === "input" ? (
          <div className="space-y-4">
            <Tabs value={tab} onValueChange={(v) => { setTab(v as typeof tab); setExtractError(null); }}>
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="SCREENSHOT">
                  <ImageUp className="h-3.5 w-3.5" />
                  Screenshot
                </TabsTrigger>
                <TabsTrigger value="TEXT">
                  <FileText className="h-3.5 w-3.5" />
                  Paste Description
                </TabsTrigger>
                <TabsTrigger value="URL">
                  <Link2 className="h-3.5 w-3.5" />
                  URL
                </TabsTrigger>
              </TabsList>

              <TabsContent value="SCREENSHOT" className="space-y-3">
                <FileDropzone
                  accept="image/png,image/jpeg,image/webp"
                  label="Upload job posting screenshot"
                  helperText="PNG, JPG, or WEBP (max 5 MB). Text is extracted with Tesseract OCR and screenshots are immediately discarded."
                  selectedFileName={screenshotFile?.name}
                  previewUrl={previewUrl}
                  onFileSelected={setScreenshotFile}
                />
              </TabsContent>

              <TabsContent value="TEXT" className="space-y-2">
                <Label htmlFor="job-paste-text">Paste job description</Label>
                <Textarea
                  id="job-paste-text"
                  rows={7}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste the job posting text (title, company, location, salary, requirements)..."
                />
              </TabsContent>

              <TabsContent value="URL" className="space-y-2">
                <Label htmlFor="job-url-fetch">Public job URL</Label>
                <Input
                  id="job-url-fetch"
                  value={jobUrlInput}
                  onChange={(e) => setJobUrlInput(e.target.value)}
                  placeholder="https://company.com/careers/role"
                />
                <p className="text-xs text-muted-foreground">
                  Fetches public HTML only. Private networks, login-walled pages, and anti-bot
                  sites are not bypassed — if blocked, paste the description instead.
                </p>
              </TabsContent>
            </Tabs>

            {extractError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <AlertDescription>{extractError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter className="sm:justify-between">
              <Button type="button" variant="ghost" onClick={startManualEntry}>
                Enter manually
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={() => handleClose(false)}>
                  Cancel
                </Button>
                <Button type="button" onClick={handleExtract} disabled={isExtracting}>
                  {isExtracting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {tab === "SCREENSHOT" ? "Extract OCR Text" : "Extract Details"}
                </Button>
              </div>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {rawExtractedText && (
              <details className="rounded-lg border border-border bg-[#101013] px-3.5 py-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-zinc-300">
                  View raw extracted text
                </summary>
                <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                  {rawExtractedText}
                </pre>
              </details>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="job-role">Role / Title *</Label>
                <Input id="job-role" placeholder="Frontend Engineer" {...register("role")} />
                <FormFieldError message={errors.role?.message} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-company">Company *</Label>
                <Input id="job-company" placeholder="Stripe" {...register("company")} />
                <FormFieldError message={errors.company?.message} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="job-location">Location</Label>
                <Input id="job-location" placeholder="Remote / Bengaluru" {...register("location")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-type">Employment Type</Label>
                <Input id="job-type" placeholder="Full-time" {...register("employmentType")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-exp">Experience Level</Label>
                <Input id="job-exp" placeholder="Mid Level" {...register("experienceLevel")} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="job-salary">Salary Range</Label>
                <Input id="job-salary" placeholder="$130k – $160k" {...register("salaryRange")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-url">Job URL</Label>
                <Input id="job-url" placeholder="https://..." {...register("jobUrl")} />
                <FormFieldError message={errors.jobUrl?.message} />
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={(value) => field.onChange(value as JobStatus)}
                    >
                      <SelectTrigger>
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
                  )}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="job-description">Job Description *</Label>
              <Textarea id="job-description" rows={5} {...register("description")} />
              <FormFieldError message={errors.description?.message} />
            </div>

            <DialogFooter className="sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep("input")}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={() => handleClose(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createJob.isPending}>
                  {createJob.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirm & Save Job
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
