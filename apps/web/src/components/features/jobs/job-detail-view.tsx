"use client";

import { JOB_STATUS_VALUES, type JobStatus } from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  Building2,
  Calendar,
  ExternalLink,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Save,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog";
import { ErrorState } from "@/components/shared/error-state";
import { FormFieldError } from "@/components/shared/form-field-error";
import { ListSkeleton } from "@/components/shared/loading-state";
import { JOB_STATUS_LABELS, JobStatusBadge } from "@/components/shared/status-badge";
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
import { useDeleteJob, useJob, useUpdateJob, useUpdateJobStatus } from "@/hooks/use-jobs";
import { ApiClientError } from "@/lib/api-client";
import { formatShortDate } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

const editJobSchema = z.object({
  company: z.string().trim().min(1, "Company is required").max(160),
  role: z.string().trim().min(1, "Role is required").max(200),
  location: z.string().trim().max(200).optional(),
  employmentType: z.string().trim().max(100).optional(),
  experienceLevel: z.string().trim().max(100).optional(),
  salaryRange: z.string().trim().max(120).optional(),
  jobUrl: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^https?:\/\/.+/i.test(v), "Invalid URL"),
  description: z.string().trim().min(1, "Description is required").max(20000),
});

type EditJobValues = z.infer<typeof editJobSchema>;

export function JobDetailView({ jobId }: { jobId: string }) {
  const router = useRouter();
  const jobQuery = useJob(jobId);
  const updateJob = useUpdateJob();
  const updateStatus = useUpdateJobStatus();
  const deleteJob = useDeleteJob();

  const [isEditing, setIsEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const { guardGuestAction } = useGuestGuard();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditJobValues>({
    resolver: zodResolver(editJobSchema),
  });

  useEffect(() => {
    if (!jobQuery.data) return;
    reset({
      company: jobQuery.data.company,
      role: jobQuery.data.role,
      location: jobQuery.data.location ?? "",
      employmentType: jobQuery.data.employmentType ?? "",
      experienceLevel: jobQuery.data.experienceLevel ?? "",
      salaryRange: jobQuery.data.salaryRange ?? "",
      jobUrl: jobQuery.data.jobUrl ?? "",
      description: jobQuery.data.description,
    });
  }, [jobQuery.data, reset]);

  if (jobQuery.isLoading) {
    return <ListSkeleton rows={3} />;
  }

  if (jobQuery.isError || !jobQuery.data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/jobs">
            <ArrowLeft className="h-4 w-4" />
            Back to Jobs
          </Link>
        </Button>
        <ErrorState
          title="Job not found"
          description="This job does not exist or you do not have access to it."
        />
      </div>
    );
  }

  const job = jobQuery.data;

  const onSave = async (values: EditJobValues) => {
    try {
      await updateJob.mutateAsync({
        id: job.id,
        data: {
          company: values.company,
          role: values.role,
          location: values.location || null,
          employmentType: values.employmentType || null,
          experienceLevel: values.experienceLevel || null,
          salaryRange: values.salaryRange || null,
          jobUrl: values.jobUrl || null,
          description: values.description,
        },
      });
      toast.success("Job updated.");
      setIsEditing(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to update job.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/jobs">
            <ArrowLeft className="h-4 w-4" />
            Back to Jobs
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" asChild>
            <Link href={`/emails?jobId=${encodeURIComponent(job.id)}`}>
              <Mail className="h-3.5 w-3.5" />
              Create Email
            </Link>
          </Button>
          {getSafeExternalUrl(job.jobUrl) && (
            <Button variant="outline" size="sm" asChild>
              <a href={getSafeExternalUrl(job.jobUrl)!} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Open Posting
              </a>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!isEditing && guardGuestAction("Editing job applications")) return;
              setIsEditing((v) => !v);
            }}
          >
            {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            {isEditing ? "Cancel Edit" : "Edit"}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              if (guardGuestAction("Deleting job applications")) return;
              setConfirmDeleteOpen(true);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <JobStatusBadge status={job.status} />
              <Badge variant="secondary">Source: {job.sourceType}</Badge>
            </div>
            <CardTitle className="text-2xl">{job.role}</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-1.5 text-zinc-200">
                <Building2 className="h-4 w-4 text-primary" />
                {job.company}
              </span>
              {job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-zinc-500" />
                  {job.location}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-zinc-500" />
                Added {formatShortDate(job.createdAt)}
              </span>
            </CardDescription>
          </div>

          <div className="w-full sm:w-48 space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Application Status
            </p>
            <Select
              value={job.status}
              onValueChange={(value) => {
                if (guardGuestAction("Updating job status")) return;
                updateStatus.mutate(
                  { id: job.id, status: value as JobStatus },
                  {
                    onSuccess: () => toast.success("Status updated."),
                    onError: (err) =>
                      toast.error(
                        err instanceof ApiClientError ? err.message : "Failed to update status.",
                      ),
                  },
                );
              }}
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
          </div>
        </CardHeader>

        <CardContent>
          {isEditing ? (
            <form onSubmit={handleSubmit(onSave)} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Role *</Label>
                  <Input {...register("role")} />
                  <FormFieldError message={errors.role?.message} />
                </div>
                <div className="space-y-1.5">
                  <Label>Company *</Label>
                  <Input {...register("company")} />
                  <FormFieldError message={errors.company?.message} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Location</Label>
                  <Input {...register("location")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Employment Type</Label>
                  <Input {...register("employmentType")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Experience Level</Label>
                  <Input {...register("experienceLevel")} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Salary Range</Label>
                  <Input {...register("salaryRange")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Job URL</Label>
                  <Input {...register("jobUrl")} />
                  <FormFieldError message={errors.jobUrl?.message} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Description *</Label>
                <Textarea rows={8} {...register("description")} />
                <FormFieldError message={errors.description?.message} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setIsEditing(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={updateJob.isPending}>
                  {updateJob.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Changes
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground">Employment Type</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {job.employmentType ?? "Not specified"}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground">Work Mode</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {job.extractedDetails?.workMode || "Not specified"}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground">Experience Level</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {job.experienceLevel ?? "Not specified"}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground">Salary Range</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {job.salaryRange ?? "Not specified"}
                  </p>
                </div>
              </div>

              {job.extractedDetails &&
                (job.extractedDetails.requiredSkills.length > 0 ||
                  job.extractedDetails.preferredSkills.length > 0 ||
                  job.extractedDetails.applicationDeadline ||
                  job.extractedDetails.recruiterContact) && (
                  <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-3 text-xs">
                    {job.extractedDetails.requiredSkills.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="font-medium text-zinc-300">Extracted Required Skills</p>
                        <div className="flex flex-wrap gap-1.5">
                          {job.extractedDetails.requiredSkills.map((skill) => (
                            <Badge key={skill} variant="secondary" className="text-[11px]">
                              {skill}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {job.extractedDetails.preferredSkills.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="font-medium text-zinc-300">Preferred Skills</p>
                        <div className="flex flex-wrap gap-1.5">
                          {job.extractedDetails.preferredSkills.map((skill) => (
                            <Badge key={skill} variant="outline" className="text-[11px]">
                              {skill}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {job.extractedDetails.applicationDeadline && (
                      <p className="text-zinc-300">
                        <span className="text-muted-foreground">Deadline: </span>
                        {job.extractedDetails.applicationDeadline}
                      </p>
                    )}
                    {job.extractedDetails.recruiterContact?.email && (
                      <p className="text-zinc-300">
                        <span className="text-muted-foreground">Contact: </span>
                        {[
                          job.extractedDetails.recruiterContact.name,
                          job.extractedDetails.recruiterContact.email,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                )}

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Job Description</h3>
                <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
                  {job.description}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDeleteDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete job?"
        description={`This will permanently remove "${job.role}" at ${job.company}.`}
        isDeleting={deleteJob.isPending}
        onConfirm={() => {
          deleteJob.mutate(job.id, {
            onSuccess: () => {
              toast.success("Job deleted.");
              router.replace("/jobs");
            },
            onError: (err) =>
              toast.error(err instanceof ApiClientError ? err.message : "Failed to delete job."),
          });
        }}
      />
    </div>
  );
}
