"use client";

import type { DuplicateReferralConflictPayload } from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  ExternalLink,
  Loader2,
  Mail,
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDeleteReferral, useReferral, useUpdateReferral } from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";
import { formatShortDate, getInitials } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

const editReferralSchema = z.object({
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
});

type EditReferralValues = z.infer<typeof editReferralSchema>;

export function ReferralDetailView({ referralId }: { referralId: string }) {
  const router = useRouter();
  const referralQuery = useReferral(referralId);
  const updateReferral = useUpdateReferral();
  const deleteReferral = useDeleteReferral();

  const [isEditing, setIsEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [duplicateConflict, setDuplicateConflict] = useState<
    DuplicateReferralConflictPayload["error"] | null
  >(null);
  const { guardGuestAction } = useGuestGuard();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditReferralValues>({
    resolver: zodResolver(editReferralSchema),
  });

  useEffect(() => {
    if (!referralQuery.data) return;
    reset({
      name: referralQuery.data.name,
      company: referralQuery.data.company,
      designation: referralQuery.data.designation ?? "",
      email: referralQuery.data.email ?? "",
      linkedinUrl: referralQuery.data.linkedinUrl ?? "",
      notes: referralQuery.data.notes ?? "",
    });
  }, [referralQuery.data, reset]);

  if (referralQuery.isLoading) {
    return <ListSkeleton rows={3} />;
  }

  if (referralQuery.isError || !referralQuery.data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/referrals">
            <ArrowLeft className="h-4 w-4" />
            Back to Referrals
          </Link>
        </Button>
        <ErrorState
          title="Referral contact not found"
          description="This contact does not exist or you do not have access to it."
        />
      </div>
    );
  }

  const contact = referralQuery.data;

  const onSave = async (values: EditReferralValues) => {
    setDuplicateConflict(null);
    try {
      await updateReferral.mutateAsync({
        id: contact.id,
        data: {
          name: values.name,
          company: values.company,
          designation: values.designation || null,
          email: values.email || null,
          linkedinUrl: values.linkedinUrl || null,
          notes: values.notes || null,
        },
      });
      toast.success("Referral contact updated.");
      setIsEditing(false);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === "DUPLICATE_REFERRAL") {
        const payload = error.details as DuplicateReferralConflictPayload | undefined;
        if (payload?.error) {
          setDuplicateConflict(payload.error);
          return;
        }
      }
      toast.error(error instanceof ApiClientError ? error.message : "Failed to update contact.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/referrals">
            <ArrowLeft className="h-4 w-4" />
            Back to Referrals
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!isEditing && guardGuestAction("Editing referral contacts")) return;
              setIsEditing((v) => !v);
              setDuplicateConflict(null);
            }}
          >
            {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            {isEditing ? "Cancel Edit" : "Edit"}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              if (guardGuestAction("Deleting referral contacts")) return;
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
          <div className="flex items-start gap-4">
            <Avatar className="h-14 w-14">
              <AvatarFallback className="text-base">{getInitials(contact.name)}</AvatarFallback>
            </Avatar>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Source: {contact.sourceType}</Badge>
              </div>
              <CardTitle className="text-2xl">{contact.name}</CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span>{contact.designation || "Role not specified"}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-orange-300 font-medium">
                  <Building2 className="h-3.5 w-3.5" />
                  {contact.company}
                </span>
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {isEditing ? (
            <form onSubmit={handleSubmit(onSave)} className="space-y-4" noValidate>
              {duplicateConflict && (
                <Alert
                  variant="destructive"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-100"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                  <div className="space-y-1">
                    <AlertTitle>Duplicate contact conflict</AlertTitle>
                    <AlertDescription>
                      <p>{duplicateConflict.message}</p>
                      <p className="text-xs text-zinc-200 mt-1">
                        Existing: <strong>{duplicateConflict.existingContact.name}</strong> at{" "}
                        <strong>{duplicateConflict.existingContact.company}</strong>
                      </p>
                    </AlertDescription>
                  </div>
                </Alert>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Full Name *</Label>
                  <Input {...register("name")} />
                  <FormFieldError message={errors.name?.message} />
                </div>
                <div className="space-y-1.5">
                  <Label>Company *</Label>
                  <Input {...register("company")} />
                  <FormFieldError message={errors.company?.message} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Designation</Label>
                  <Input {...register("designation")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Email (optional)</Label>
                  <Input type="email" {...register("email")} />
                  <FormFieldError message={errors.email?.message} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>LinkedIn URL (optional)</Label>
                <Input {...register("linkedinUrl")} />
                <FormFieldError message={errors.linkedinUrl?.message} />
              </div>

              <div className="space-y-1.5">
                <Label>Notes (optional)</Label>
                <Textarea rows={4} {...register("notes")} />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsEditing(false);
                    setDuplicateConflict(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={updateReferral.isPending}>
                  {updateReferral.isPending ? (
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
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1">
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-zinc-500" />
                    Email Address
                  </p>
                  <p className="text-sm font-medium text-foreground break-all">
                    {contact.email || "Not provided"}
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1">
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
                    LinkedIn Profile
                  </p>
                  {getSafeExternalUrl(contact.linkedinUrl) ? (
                    <a
                      href={getSafeExternalUrl(contact.linkedinUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-primary hover:underline break-all"
                    >
                      {contact.linkedinUrl}
                    </a>
                  ) : (
                    <p className="text-sm font-medium text-foreground">
                      {contact.linkedinUrl || "Not provided"}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-zinc-500" />
                    Added On
                  </p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {formatShortDate(contact.createdAt)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-[#111114] p-4">
                  <p className="text-xs text-muted-foreground">Last Updated</p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {formatShortDate(contact.updatedAt)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Notes</h3>
                <div className="rounded-lg border border-border bg-[#111114] p-4 text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
                  {contact.notes || "No context notes added yet."}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDeleteDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete referral contact?"
        description={`This will permanently remove ${contact.name} (${contact.company}).`}
        isDeleting={deleteReferral.isPending}
        onConfirm={() => {
          deleteReferral.mutate(contact.id, {
            onSuccess: () => {
              toast.success("Referral contact deleted.");
              router.replace("/referrals");
            },
            onError: (err) =>
              toast.error(
                err instanceof ApiClientError ? err.message : "Failed to delete contact.",
              ),
          });
        }}
      />
    </div>
  );
}
