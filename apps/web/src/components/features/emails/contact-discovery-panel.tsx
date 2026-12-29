"use client";

import type { DiscoveredContactDTO } from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, Search, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError } from "@/lib/api-client";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { getSafeExternalUrl } from "@/lib/utils";
import { contactsService } from "@/services/contacts.service";

import type { RecipientField } from "@/lib/compose-helpers";

interface ContactDiscoveryPanelProps {
  company: string;
  jobId?: string;
  jobUrl?: string | null;
  onSelectRecipient: (email: string, mode: RecipientField) => void;
}

export function ContactDiscoveryPanel({
  company,
  jobId,
  jobUrl,
  onSelectRecipient,
}: ContactDiscoveryPanelProps) {
  const { guardGuestAction } = useGuestGuard();
  const queryClient = useQueryClient();
  const [domainInput, setDomainInput] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);

  useEffect(() => {
    setLastMessage(null);
  }, [company, jobId]);

  const savedQuery = useQuery({
    queryKey: ["contacts", { company: company.trim(), jobId: jobId ?? "" }],
    queryFn: ({ signal }) =>
      contactsService.list({ company: company.trim() || undefined, jobId }, signal),
    enabled: Boolean(company.trim() || jobId),
    staleTime: QUERY_CACHE_POLICY.contacts.staleTime,
  });

  const discoverMutation = useMutation({
    mutationFn: () =>
      contactsService.discover({
        company: company.trim() || "Company",
        domain: domainInput.trim() || undefined,
        jobUrl: jobUrl ?? undefined,
        jobId: jobId || undefined,
      }),
    onSuccess: (res) => {
      setLastMessage(res.message);
      queryClient.setQueryData(
        ["contacts", { company: company.trim(), jobId: jobId ?? "" }],
        res.contacts,
      );
      if (res.contacts.length > 0) {
        toast.success(`Found ${res.contacts.length} publicly listed contact(s).`);
      } else {
        toast.info("No publicly listed contacts found on the checked pages.");
      }
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError ? err.message : "Could not search public contacts right now.",
      );
    },
  });

  const contacts: DiscoveredContactDTO[] = savedQuery.data ?? [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-primary" />
          People you can reach out to
        </CardTitle>
        <CardDescription>
          Checks public company pages for listed recruiting or contact emails. No addresses are
          guessed or fabricated.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="discover-domain" className="text-xs">
            Official company website (optional if job URL is saved)
          </Label>
          <div className="flex gap-2">
            <Input
              id="discover-domain"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="e.g., acme.com"
              className="text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={discoverMutation.isPending || (!company.trim() && !domainInput.trim())}
              onClick={() => {
                if (guardGuestAction("Discovering public company contacts")) return;
                discoverMutation.mutate();
              }}
              className="shrink-0"
            >
              {discoverMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              Find
            </Button>
          </div>
        </div>

        {lastMessage && (
          <p className="rounded-lg border border-border bg-[#111114] px-3 py-2 text-[11px] text-zinc-300">
            {lastMessage}
          </p>
        )}

        {savedQuery.isLoading ? (
          <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading saved contacts…
          </div>
        ) : contacts.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No publicly listed contacts found yet. You can still apply using the company&apos;s
            official careers email or job application link.
          </p>
        ) : (
          <div className="space-y-2.5">
            {contacts.map((contact) => {
              const safeSource = getSafeExternalUrl(contact.sourceUrl);
              return (
                <div
                  key={contact.id}
                  className="rounded-lg border border-border bg-[#111114] p-3 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">
                        {contact.name || contact.designation}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {contact.designation} · {contact.company}
                      </p>
                      <p className="font-mono text-[11px] text-orange-300 truncate mt-0.5">
                        {contact.email}
                      </p>
                    </div>
                    <Badge
                      variant={
                        contact.verificationStatus === "VERIFIED"
                          ? "success"
                          : contact.verificationStatus === "DISCOVERED"
                            ? "info"
                            : "warning"
                      }
                      className="text-[10px]"
                    >
                      {contact.verificationStatus === "VERIFIED"
                        ? "Verified"
                        : contact.verificationStatus === "DISCOVERED"
                          ? "Discovered"
                          : "Unverified"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {safeSource ? (
                      <a
                        href={safeSource}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-zinc-200 truncate max-w-[180px]"
                      >
                        Source <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => onSelectRecipient(contact.email, "cc")}
                      >
                        + CC
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => onSelectRecipient(contact.email, "bcc")}
                      >
                        + BCC
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => onSelectRecipient(contact.email, "to")}
                      >
                        <UserPlus className="h-3 w-3" />
                        Use as To
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
