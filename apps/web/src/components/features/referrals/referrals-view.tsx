"use client";

import type { ReferralContactDTO } from "@applyflow/shared";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Mail,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton, StatGridSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDeleteReferral, useReferrals } from "@/hooks/use-referrals";
import { ApiClientError } from "@/lib/api-client";
import { formatRelativeDate, getInitials } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

const AddReferralDialog = dynamic(
  () =>
    import("@/components/features/referrals/add-referral-dialog").then((m) => m.AddReferralDialog),
  { ssr: false },
);

const PAGE_LIMIT = 9;

export function ReferralsView() {
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [contactToDelete, setContactToDelete] = useState<ReferralContactDTO | null>(null);

  const trimmedSearch = search.trim();
  const debouncedSearch = useDebouncedValue(trimmedSearch, 350);
  const isDebouncing = trimmedSearch !== debouncedSearch;

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const referralsQuery = useReferrals({
    page,
    limit: PAGE_LIMIT,
    search: debouncedSearch || undefined,
    company: companyFilter === "ALL" ? undefined : companyFilter,
  });

  const deleteReferral = useDeleteReferral();
  const { guardGuestAction } = useGuestGuard();

  const contacts = referralsQuery.data?.referrals ?? [];
  const companies = referralsQuery.data?.companies ?? [];
  const pagination = referralsQuery.data?.pagination ?? {
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  };

  const withEmailCount = contacts.filter((c) => Boolean(c.email)).length;
  const withLinkedInCount = contacts.filter((c) => Boolean(c.linkedinUrl)).length;
  const hasActiveFilters = Boolean(search.trim()) || companyFilter !== "ALL";

  const handleSearchChange = (value: string) => {
    setSearch(value);
  };

  const handleCompanyChange = (value: string) => {
    setCompanyFilter(value);
    setPage(1);
  };

  const handleConfirmDelete = () => {
    if (!contactToDelete) return;
    if (guardGuestAction("Deleting referral contacts")) return;
    deleteReferral.mutate(contactToDelete.id, {
      onSuccess: () => {
        toast.success("Referral contact deleted.");
        setContactToDelete(null);
      },
      onError: (err) =>
        toast.error(err instanceof ApiClientError ? err.message : "Failed to delete contact."),
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Referrals"
        description="Store and organize your personal referral contacts by company from manual entry, pasted text, or screenshots."
        actions={
          <Button
            onClick={() => {
              if (guardGuestAction("Saving referral contacts")) return;
              setDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Referral Contact
          </Button>
        }
      />

      {referralsQuery.isError ? (
        <ErrorState
          description={
            referralsQuery.error instanceof ApiClientError
              ? referralsQuery.error.message
              : "Could not load referral contacts from the server."
          }
          onRetry={() => void referralsQuery.refetch()}
        />
      ) : referralsQuery.isLoading ? (
        <div className="space-y-6">
          <StatGridSkeleton count={4} />
          <ListSkeleton rows={4} />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Matching Contacts" value={pagination.total} icon={Users} accent />
            <StatCard label="Companies Saved" value={companies.length} icon={Building2} />
            <StatCard label="With Email (page)" value={withEmailCount} icon={Mail} />
            <StatCard label="With LinkedIn (page)" value={withLinkedInCount} icon={ExternalLink} />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1 max-w-md">
                {isDebouncing || (referralsQuery.isFetching && !referralsQuery.isLoading) ? (
                  <Loader2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />
                ) : (
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                )}
                <Input
                  value={search}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  placeholder="Search by name, company, or designation..."
                  className="pl-9"
                  aria-label="Search referral contacts"
                />
              </div>

              <Select value={companyFilter} onValueChange={handleCompanyChange}>
                <SelectTrigger className="w-full sm:w-[200px]" aria-label="Filter by company">
                  <SelectValue placeholder="All companies" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Companies</SelectItem>
                  {companies.map((company) => (
                    <SelectItem key={company} value={company}>
                      {company}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setCompanyFilter("ALL");
                    setPage(1);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>

            <span className="text-xs text-muted-foreground tabular-nums">
              {pagination.total} {pagination.total === 1 ? "contact" : "contacts"}
            </span>
          </div>

          {contacts.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No referral contacts found"
              description={
                hasActiveFilters
                  ? "Try clearing your search or company filter."
                  : "Add your first referral contact manually, by pasting text, or uploading a screenshot."
              }
              action={
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Add Referral Contact
                </Button>
              }
            />
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {contacts.map((contact) => (
                  <Card
                    key={contact.id}
                    className="flex flex-col justify-between p-5 transition-colors hover:border-[#363640]"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start gap-3">
                        <Avatar className="h-10 w-10">
                          <AvatarFallback>{getInitials(contact.name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/referrals/${contact.id}`}
                            className="block truncate text-base font-semibold text-foreground hover:text-primary transition-colors"
                          >
                            {contact.name}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">
                            {contact.designation || "Role not specified"}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="default">{contact.company}</Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {contact.sourceType}
                        </Badge>
                      </div>

                      {contact.email && (
                        <p className="truncate text-xs text-zinc-300 flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                          {contact.email}
                        </p>
                      )}

                      <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">
                        {contact.notes || "No notes added yet."}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3.5">
                      <span className="text-[11px] text-zinc-500">
                        Added {formatRelativeDate(contact.createdAt)}
                      </span>
                      <div className="flex items-center gap-1">
                        {getSafeExternalUrl(contact.linkedinUrl) && (
                          <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                            <a
                              href={getSafeExternalUrl(contact.linkedinUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`LinkedIn profile of ${contact.name}`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-zinc-400 hover:text-red-400"
                          onClick={() => setContactToDelete(contact)}
                          aria-label={`Delete ${contact.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                          <Link href={`/referrals/${contact.id}`}>Details</Link>
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-xs">
                  <span className="text-muted-foreground">
                    Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pagination.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {dialogOpen && <AddReferralDialog open={dialogOpen} onOpenChange={setDialogOpen} />}

      <ConfirmDeleteDialog
        open={Boolean(contactToDelete)}
        onOpenChange={(open) => !open && setContactToDelete(null)}
        title="Delete referral contact?"
        description={`This will permanently remove ${contactToDelete?.name ?? ""} (${contactToDelete?.company ?? ""}).`}
        isDeleting={deleteReferral.isPending}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
