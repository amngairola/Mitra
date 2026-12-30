"use client";

import type { ReferralSuggestionDTO } from "@applyflow/shared";
import {
  AlertCircle,
  Check,
  Copy,
  Linkedin,
  Loader2,
  Mail,
  RefreshCw,
  Users,
} from "lucide-react";
import Link from "next/link";
import { ContactDiscoveryPanel } from "@/components/features/emails/contact-discovery-panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  buildLinkedInReferralNote,
  getEmailAssignmentField,
  getSafeLinkedInProfileUrl,
  type RecipientField,
} from "@/lib/compose-helpers";

interface ComposerReferralsSectionProps {
  referralsTitle?: string;
  activeTab: "referrals" | "contacts";
  onTabChange: (tab: "referrals" | "contacts") => void;
  activeCompany: string;
  activeRole: string;
  selectedJobId: string;
  jobUrl: string | null;
  searchedCompanyLabel: string;
  isDiscoveringReferrals: boolean;
  hasSearchedReferrals: boolean;
  referralError: string | null;
  referralSuggestions: ReferralSuggestionDTO[];
  currentRecipient: string;
  ccInput: string;
  bccInput: string;
  userLinkedInUrl: string | null;
  candidateName: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string, message: string) => Promise<boolean> | void;
  onFindReferrals: () => void;
  onAssignContactEmail: (email: string, field: RecipientField) => void;
  onSelectDiscoveredRecipient: (email: string, mode: "to" | "cc" | "bcc") => void;
}

export function ComposerReferralsSection({
  referralsTitle = "Suggested Referral Contacts",
  activeTab,
  onTabChange,
  activeCompany,
  activeRole,
  selectedJobId,
  jobUrl,
  searchedCompanyLabel,
  isDiscoveringReferrals,
  hasSearchedReferrals,
  referralError,
  referralSuggestions,
  currentRecipient,
  ccInput,
  bccInput,
  userLinkedInUrl,
  candidateName,
  copiedKey,
  onCopy,
  onFindReferrals,
  onAssignContactEmail,
  onSelectDiscoveredRecipient,
}: ComposerReferralsSectionProps) {
  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => onTabChange(v as "referrals" | "contacts")}
    >
      <TabsList className="w-full justify-start">
        <TabsTrigger value="referrals" className="text-xs">
          <Users className="h-3.5 w-3.5" />
          {referralsTitle}
          {referralSuggestions.length > 0 && (
            <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px]">
              {referralSuggestions.length}
            </Badge>
          )}
        </TabsTrigger>
        <TabsTrigger value="contacts" className="text-xs">
          <Mail className="h-3.5 w-3.5" />
          Domain Contact Discovery
        </TabsTrigger>
      </TabsList>

      <TabsContent value="referrals" className="mt-3">
        <Card>
          <CardHeader className="pb-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-semibold">
                  {referralsTitle}
                </CardTitle>
                <CardDescription className="text-xs">
                  Matching saved contacts for{" "}
                  {searchedCompanyLabel || activeCompany || "your target company"}. Assign To, CC,
                  or BCC manually.
                </CardDescription>
              </div>
              {activeCompany && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0"
                  disabled={isDiscoveringReferrals}
                  onClick={onFindReferrals}
                >
                  {isDiscoveringReferrals ? (
                    <Loader2 className="h-3 w-3 motion-safe:animate-spin" />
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
              <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 text-primary motion-safe:animate-spin" />
                Searching matching referral contacts…
              </div>
            ) : referralError ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <AlertDescription className="text-xs">{referralError}</AlertDescription>
                  {activeCompany && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={onFindReferrals}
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
                description="Generate your email to search matching referral contacts alongside the draft."
              />
            ) : referralSuggestions.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No matching referrals found"
                description={
                  searchedCompanyLabel
                    ? `No saved referral contacts matched ${searchedCompanyLabel}.`
                    : "Add referral contacts to get company suggestions here."
                }
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/referrals">Manage Referrals</Link>
                  </Button>
                }
              />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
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
                      className="rounded-lg border border-border bg-muted/35 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{contact.name}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {contact.designation
                              ? `${contact.designation} · ${contact.company}`
                              : contact.company}
                          </p>
                        </div>
                        <Badge
                          variant={contact.matchType === "exact_company" ? "success" : "secondary"}
                          className="shrink-0 text-[10px]"
                        >
                          {contact.matchType === "exact_company" ? "Exact" : "Match"}
                        </Badge>
                      </div>

                      {contact.email ? (
                        <p className="font-mono text-[11px] text-primary truncate">
                          {contact.email}
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No email saved</p>
                      )}

                      {contact.email && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(["to", "cc", "bcc"] as const).map((field) => (
                            <Button
                              key={field}
                              type="button"
                              size="sm"
                              variant={assigned === field ? "default" : "outline"}
                              className="h-6 px-2 text-[10px] uppercase"
                              onClick={() => onAssignContactEmail(contact.email!, field)}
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
                              LinkedIn
                            </a>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[10px]"
                            onClick={() =>
                              void onCopy(
                                buildLinkedInReferralNote({
                                  contactName: contact.name,
                                  company: contact.company,
                                  role: activeRole,
                                  candidateName,
                                }),
                                `li-msg-${contact.id}`,
                                "LinkedIn message copied",
                              )
                            }
                          >
                            {copiedKey === `li-msg-${contact.id}` ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            Copy Note
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="contacts" className="mt-3">
        <ContactDiscoveryPanel
          company={activeCompany}
          jobId={selectedJobId || undefined}
          jobUrl={jobUrl}
          onSelectRecipient={onSelectDiscoveredRecipient}
        />
      </TabsContent>
    </Tabs>
  );
}
