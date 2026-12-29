"use client";

import { useQuery } from "@tanstack/react-query";
import { Briefcase, Mail, Sparkles, Users, Globe2, ArrowRight, LayoutDashboard } from "lucide-react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/layout/brand-logo";
import { PublicPortfolioView } from "@/components/portfolio/public-portfolio-view";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { JobEmailStatusBadge, JobStatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiClientError } from "@/lib/api-client";
import { formatRelativeDate } from "@/lib/format";
import { useAuth } from "@/providers/auth-provider";
import { demoService } from "@/services/demo.service";

export default function GuestModePage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [startingDemo, setStartingDemo] = useState(false);

  const guestQuery = useQuery({
    queryKey: ["demo", "guest"],
    queryFn: ({ signal }) => demoService.getGuestData(signal),
    staleTime: 5 * 60_000,
  });

  const handleStartDemoAccount = async () => {
    setStartingDemo(true);
    try {
      const auth = await demoService.loginAsDemo();
      setSession(auth);
      router.replace("/dashboard");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not launch demo account.");
    } finally {
      setStartingDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <BrandLogo href="/guest" />
            <Badge variant="warning" className="hidden sm:inline-flex">
              Guest Demo
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={startingDemo}
              onClick={() => void handleStartDemoAccount()}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {startingDemo ? "Opening…" : "Interactive Demo"}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void signIn("google", { callbackUrl: "/auth/google/complete" })}
            >
              Continue with Google
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 space-y-6">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong>Read-only Guest Mode</strong> — You are exploring isolated sample data. Real
            accounts, Gmail connections, and email delivery are disabled.
          </span>
          <Link href="/login" className="font-medium text-amber-200 underline underline-offset-4">
            Sign in
          </Link>
        </div>

        {guestQuery.isLoading ? (
          <ListSkeleton rows={4} />
        ) : guestQuery.isError || !guestQuery.data ? (
          <ErrorState
            description="Could not load sample workspace data right now."
            onRetry={() => void guestQuery.refetch()}
          />
        ) : (
          <Tabs defaultValue="dashboard" className="space-y-6">
            <TabsList className="flex-wrap">
              <TabsTrigger value="dashboard">
                <LayoutDashboard className="h-3.5 w-3.5" />
                Dashboard
              </TabsTrigger>
              <TabsTrigger value="jobs">
                <Briefcase className="h-3.5 w-3.5" />
                Sample Jobs
              </TabsTrigger>
              <TabsTrigger value="referrals">
                <Users className="h-3.5 w-3.5" />
                Referrals
              </TabsTrigger>
              <TabsTrigger value="emails">
                <Mail className="h-3.5 w-3.5" />
                Email History
              </TabsTrigger>
              <TabsTrigger value="portfolio">
                <Globe2 className="h-3.5 w-3.5" />
                Public Profile
              </TabsTrigger>
            </TabsList>

            <TabsContent value="dashboard" className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Sample Jobs", value: guestQuery.data.metrics.totalJobs },
                  { label: "Interviews", value: guestQuery.data.metrics.interviewCount },
                  { label: "Referral Contacts", value: guestQuery.data.metrics.referralsCount },
                  { label: "Emails Sent (Sample)", value: guestQuery.data.metrics.emailsSentCount },
                ].map((stat) => (
                  <Card key={stat.label}>
                    <CardHeader className="pb-2">
                      <CardDescription>{stat.label}</CardDescription>
                      <CardTitle className="text-3xl tabular-nums">{stat.value}</CardTitle>
                    </CardHeader>
                  </Card>
                ))}
              </div>
              <Card>
                <CardHeader>
                  <CardTitle>{guestQuery.data.profile.name}</CardTitle>
                  <CardDescription>
                    {guestQuery.data.profile.headline} · {guestQuery.data.profile.location}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {guestQuery.data.profile.summary}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {guestQuery.data.profile.skills.map((skill) => (
                      <Badge key={skill} variant="secondary">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="jobs" className="grid gap-4 md:grid-cols-2">
              {guestQuery.data.jobs.map((job) => (
                <Card key={job.id} className="p-5 space-y-3">
                  <div className="space-y-1">
                    <p className="text-base font-semibold">{job.role}</p>
                    <p className="text-xs text-muted-foreground">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                      {job.salaryRange ? ` · ${job.salaryRange}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <JobStatusBadge status={job.status} />
                    <JobEmailStatusBadge status={job.emailStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{job.description}</p>
                </Card>
              ))}
            </TabsContent>

            <TabsContent value="referrals" className="grid gap-4 md:grid-cols-3">
              {guestQuery.data.referrals.map((ref) => (
                <Card key={ref.id} className="p-5 space-y-2">
                  <p className="font-semibold text-sm">{ref.name}</p>
                  <p className="text-xs text-orange-300">
                    {ref.designation} · {ref.company}
                  </p>
                  {ref.email && <p className="font-mono text-[11px] text-zinc-400">{ref.email}</p>}
                  {ref.notes && <p className="text-xs text-muted-foreground">{ref.notes}</p>}
                </Card>
              ))}
            </TabsContent>

            <TabsContent value="emails" className="space-y-3">
              {guestQuery.data.emailLogs.map((log) => (
                <Card key={log.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">{log.subject}</p>
                    <p className="text-xs text-muted-foreground">To: {log.recipientEmail}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={log.action === "SENT" ? "success" : "warning"}>
                      {log.action === "SENT" ? "Sent (Sample)" : "Draft (Sample)"}
                    </Badge>
                    <span className="text-[11px] text-zinc-500">
                      {formatRelativeDate(log.createdAt)}
                    </span>
                  </div>
                </Card>
              ))}
            </TabsContent>

            <TabsContent value="portfolio">
              <div className="overflow-hidden rounded-2xl border border-border">
                <PublicPortfolioView
                  portfolio={guestQuery.data.portfolio}
                  isPublished={false}
                  previewMode={false}
                />
              </div>
            </TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
}
