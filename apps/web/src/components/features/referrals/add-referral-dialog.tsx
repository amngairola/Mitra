"use client";

import type {
  DuplicateReferralConflictPayload,
  ExtractedReferralData,
  ReferralSourceType,
} from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ClipboardPaste,
  ImageUp,
  Loader2,
  Sparkles,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FileDropzone } from "@/components/shared/file-dropzone";
import { FormFieldError } from "@/components/shared/form-field-error";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  useCreateReferral,
  useExtractReferralScreenshot,
  useExtractReferralText,
} from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";

const referralFormSchema = z.object({
  name: z.string().trim().min(1, "Contact name is required").max(160),
  company: z.string().trim().min(1, "Company name is required").max(160),
  designation: z.string().trim().max(160).optional(),
  email: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || z.string().email().safeParse(value).success,
      "Enter a valid email address",
    ),
  linkedinUrl: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/.+/i.test(value),
      "Enter a valid LinkedIn URL (https://linkedin.com/in/...)",
    ),
  notes: z.string().trim().max(2000).optional(),
  sourceType: z.enum(["SCREENSHOT", "TEXT", "MANUAL"]),
});

type ReferralFormValues = z.infer<typeof referralFormSchema>;

interface AddReferralDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddReferralDialog({ open, onOpenChange }: AddReferralDialogProps) {
  const createReferral = useCreateReferral();
  const extractText = useExtractReferralText();
  const extractScreenshot = useExtractReferralScreenshot();

  const [source, setSource] = useState<ReferralSourceType>("MANUAL");
  const [step, setStep] = useState<"input" | "review">("input");
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawText, setRawText] = useState("");
  const [rawExtracted, setRawExtracted] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<
    DuplicateReferralConflictPayload["error"] | null
  >(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ReferralFormValues>({
    resolver: zodResolver(referralFormSchema),
    defaultValues: {
      name: "",
      company: "",
      designation: "",
      email: "",
      linkedinUrl: "",
      notes: "",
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
      setSource("MANUAL");
      setStep("input");
      setScreenshotFile(null);
      setRawText("");
      setRawExtracted(null);
      setExtractError(null);
      setDuplicateConflict(null);
    }
  };

  const applyExtracted = (data: ExtractedReferralData) => {
    reset({
      name: data.name,
      company: data.company,
      designation: data.designation,
      email: data.email,
      linkedinUrl: data.linkedinUrl,
      notes: data.notes,
      sourceType: data.sourceType,
    });
    setRawExtracted(data.rawText || null);
    setExtractError(null);
    setDuplicateConflict(null);
    setStep("review");
  };

  const handleExtract = async () => {
    setExtractError(null);
    try {
      if (source === "SCREENSHOT") {
        if (!screenshotFile) {
          setExtractError("Select a PNG, JPG, or WEBP screenshot first.");
          return;
        }
        const extracted = await extractScreenshot.mutateAsync(screenshotFile);
        applyExtracted(extracted);
        return;
      }

      if (source === "TEXT") {
        if (rawText.trim().length < 5) {
          setExtractError("Paste at least 5 characters of contact text.");
          return;
        }
        const extracted = await extractText.mutateAsync(rawText);
        applyExtracted(extracted);
        return;
      }

      reset({
        name: "",
        company: "",
        designation: "",
        email: "",
        linkedinUrl: "",
        notes: "",
        sourceType: "MANUAL",
      });
      setRawExtracted(null);
      setDuplicateConflict(null);
      setStep("review");
    } catch (error) {
      setExtractError(
        error instanceof ApiClientError
          ? error.message
          : "Could not extract contact details. Please try manual entry.",
      );
    }
  };

  const onSubmit = async (values: ReferralFormValues) => {
    setDuplicateConflict(null);
    try {
      await createReferral.mutateAsync({
        name: values.name,
        company: values.company,
        designation: values.designation || null,
        email: values.email || null,
        linkedinUrl: values.linkedinUrl || null,
        notes: values.notes || null,
        sourceType: values.sourceType,
      });
      toast.success("Referral contact saved.");
      handleClose(false);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === "DUPLICATE_REFERRAL") {
        const payload = error.details as DuplicateReferralConflictPayload | undefined;
        if (payload?.error) {
          setDuplicateConflict(payload.error);
          return;
        }
      }
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save contact.");
    }
  };

  const isExtracting = extractText.isPending || extractScreenshot.isPending;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {step === "review" ? "Review Contact Before Saving" : "Add Referral Contact"}
          </DialogTitle>
          <DialogDescription>
            {step === "review"
              ? "Confirm and edit extracted fields before saving. Nothing is overwritten automatically."
              : "Import via screenshot OCR, pasted profile text, or enter details manually."}
          </DialogDescription>
        </DialogHeader>

        {step === "input" ? (
          <div className="space-y-4">
            <Tabs
              value={source}
              onValueChange={(value) => {
                setSource(value as ReferralSourceType);
                setExtractError(null);
              }}
            >
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="SCREENSHOT">
                  <ImageUp className="h-3.5 w-3.5" />
                  Screenshot
                </TabsTrigger>
                <TabsTrigger value="TEXT">
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Paste Text
                </TabsTrigger>
                <TabsTrigger value="MANUAL">
                  <UserPlus className="h-3.5 w-3.5" />
                  Manual
                </TabsTrigger>
              </TabsList>

              <TabsContent value="SCREENSHOT" className="space-y-3">
                <FileDropzone
                  accept="image/png,image/jpeg,image/webp"
                  label="Upload profile or contact screenshot"
                  helperText="PNG, JPG, or WEBP (max 5 MB). Text is extracted automatically and screenshots are immediately discarded."
                  selectedFileName={screenshotFile?.name}
                  previewUrl={previewUrl}
                  onFileSelected={setScreenshotFile}
                />
              </TabsContent>

              <TabsContent value="TEXT" className="space-y-2">
                <Label htmlFor="referral-raw-text">Paste profile text or contact details</Label>
                <Textarea
                  id="referral-raw-text"
                  rows={5}
                  value={rawText}
                  onChange={(event) => setRawText(event.target.value)}
                  placeholder="Paste name, company, designation, email, or LinkedIn URL..."
                />
              </TabsContent>

              <TabsContent value="MANUAL">
                <p className="py-2 text-sm text-muted-foreground">
                  Enter contact details directly in the next step. Name and company are required.
                </p>
              </TabsContent>
            </Tabs>

            {extractError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <AlertDescription>{extractError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleExtract} disabled={isExtracting}>
                {isExtracting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : source === "MANUAL" ? null : (
                  <Sparkles className="h-4 w-4" />
                )}
                {source === "MANUAL"
                  ? "Continue to Form"
                  : source === "SCREENSHOT"
                    ? "Extract OCR Text"
                    : "Extract Contact"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {duplicateConflict && (
              <Alert variant="destructive" className="border-amber-500/40 bg-amber-500/10 text-amber-100">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                <div className="space-y-2">
                  <AlertTitle>Possible duplicate contact found</AlertTitle>
                  <AlertDescription className="space-y-1">
                    <p>{duplicateConflict.message}</p>
                    <p className="text-xs text-zinc-200">
                      Existing: <strong>{duplicateConflict.existingContact.name}</strong> at{" "}
                      <strong>{duplicateConflict.existingContact.company}</strong>
                      {duplicateConflict.existingContact.designation
                        ? ` · ${duplicateConflict.existingContact.designation}`
                        : ""}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                        <Link
                          href={`/referrals/${duplicateConflict.existingContact.id}`}
                          onClick={() => handleClose(false)}
                        >
                          View / Edit Existing Contact
                        </Link>
                      </Button>
                    </div>
                  </AlertDescription>
                </div>
              </Alert>
            )}

            {rawExtracted && (
              <details className="rounded-lg border border-border bg-[#101013] px-3.5 py-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-zinc-300">
                  View raw extracted text
                </summary>
                <pre className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                  {rawExtracted}
                </pre>
              </details>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ref-name">Full name *</Label>
                <Input id="ref-name" placeholder="Ananya Sharma" {...register("name")} />
                <FormFieldError message={errors.name?.message} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-company">Company *</Label>
                <Input id="ref-company" placeholder="Vercel" {...register("company")} />
                <FormFieldError message={errors.company?.message} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ref-designation">Designation</Label>
                <Input
                  id="ref-designation"
                  placeholder="Senior Frontend Engineer"
                  {...register("designation")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-email">Email (optional)</Label>
                <Input
                  id="ref-email"
                  type="email"
                  placeholder="name@company.com"
                  {...register("email")}
                />
                <FormFieldError message={errors.email?.message} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ref-linkedin">LinkedIn URL (optional)</Label>
              <Input
                id="ref-linkedin"
                placeholder="https://linkedin.com/in/username"
                {...register("linkedinUrl")}
              />
              <FormFieldError message={errors.linkedinUrl?.message} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ref-notes">Notes (optional)</Label>
              <Textarea
                id="ref-notes"
                rows={3}
                placeholder="Shared connection, meetup context, or target team..."
                {...register("notes")}
              />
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
                <Button type="submit" disabled={createReferral.isPending}>
                  {createReferral.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Referral Contact
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
