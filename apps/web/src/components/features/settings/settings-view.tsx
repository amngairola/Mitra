"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ComposioIntegrationsCard } from "@/components/features/settings/composio-integrations-card";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatShortDate, getInitials } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useAuth } from "@/providers/auth-provider";

export function SettingsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    variant: "info" | "destructive";
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    const composioState = searchParams.get("composio");
    if (composioState === "connected") {
      const tk = searchParams.get("toolkit");
      setStatusBanner({
        variant: "info",
        title: "Integration connected",
        message: tk ? `${tk} is now connected via Composio.` : "Integration connected via Composio.",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      router.replace("/settings");
    } else if (composioState === "error") {
      setStatusBanner({
        variant: "destructive",
        title: "Integration connection failed",
        message:
          searchParams.get("reason") ||
          "Unable to connect integration via Composio. Please try again.",
      });
      router.replace("/settings");
    }
  }, [searchParams, router, queryClient]);

  const isGuest = Boolean(user?.isGuest || user?.isDemo);
  const accountName = user?.name ?? "Mitraa User";
  const accountEmail = isGuest ? "Temporary isolated guest workspace" : (user?.email ?? "");
  const isGoogleUser = user?.authProvider === "GOOGLE";

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      toast.success("You have been signed out.");
      router.replace("/login");
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your account, workspace integrations, and session."
      />

      {statusBanner && (
        <Alert variant={statusBanner.variant}>
          {statusBanner.variant === "destructive" ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-primary mt-0.5" />
          )}
          <div>
            <AlertTitle>{statusBanner.title}</AlertTitle>
            <AlertDescription>{statusBanner.message}</AlertDescription>
          </div>
        </Alert>
      )}

      {/* Account Information */}
      <Card>
        <CardHeader>
          <CardTitle>Account Information</CardTitle>
          <CardDescription>Your Mitraa account details.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar className="h-14 w-14">
              {user?.avatarUrl && (
                <AvatarImage
                  src={user.avatarUrl}
                  alt={accountName}
                  referrerPolicy="no-referrer"
                />
              )}
              <AvatarFallback className="text-base">{getInitials(accountName)}</AvatarFallback>
            </Avatar>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-foreground">{accountName}</p>
                <Badge variant={isGuest ? "warning" : "default"}>
                  {isGuest ? "Guest Demo" : isGoogleUser ? "Google Sign-In" : "Account"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{accountEmail}</p>
              {user && (
                <p className="text-xs text-zinc-500">Joined {formatShortDate(user.createdAt)}</p>
              )}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.push("/profile")}>
            {isGuest ? "View Career Profile" : "Edit Career Profile"}
          </Button>
        </CardContent>
      </Card>

      {/* Email Workflow & Google Sign-In Identity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-primary" />
                  Manual Email &amp; Gmail Compose
                </CardTitle>
                <CardDescription>
                  Mitraa generates personalized templates you copy or open in Gmail Compose directly.
                </CardDescription>
              </div>
              <Badge variant="secondary">No OAuth required</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-muted-foreground">
            <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5">
              <p className="text-zinc-200 font-medium">Copy &amp; Open in Gmail workflow active</p>
              <p>
                Mitraa never connects to your inbox or sends emails automatically. Review generated
                templates in the Email Composer and send from your own email client.
              </p>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/emails">Open Email Composer</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" />
                  Google Sign-In
                </CardTitle>
                <CardDescription>
                  Identity authentication is kept strictly separate from your mailbox.
                </CardDescription>
              </div>
              <Badge variant={isGoogleUser ? "success" : isGuest ? "warning" : "secondary"}>
                {isGuest
                  ? "Guest Session"
                  : isGoogleUser
                    ? "Signed in with Google"
                    : "Verified Account"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5 text-xs">
              <p className="text-muted-foreground">
                {isGuest ? "Workspace status:" : "Sign-in email:"}{" "}
                <span className="text-zinc-200 font-medium">{accountEmail}</span>
              </p>
              <p className="text-muted-foreground">
                Signing in with Google never grants Gmail read, draft, or send access.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <ComposioIntegrationsCard />

      {/* Privacy & Security */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Privacy &amp; Security
            </CardTitle>
            <CardDescription>
              Review what data Mitraa stores and how AI drafting uses your career profile.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild className="shrink-0">
            <Link href="/privacy">View Policy</Link>
          </Button>
        </CardHeader>
      </Card>

      {/* Logout */}
      <Card className="border-red-500/20">
        <CardHeader>
          <CardTitle>Session</CardTitle>
          <CardDescription>Sign out of your account on this device.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={handleLogout} disabled={isLoggingOut}>
            <LogOut className="h-4 w-4" />
            {isLoggingOut ? "Signing out…" : "Logout"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
