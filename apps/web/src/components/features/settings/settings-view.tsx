"use client";

import {
  AlertCircle,
  CheckCircle2,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { ComposioIntegrationsCard } from "@/components/features/settings/composio-integrations-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDisconnectGmail, useGmailStatus } from "@/hooks/use-gmail";
import { ApiClientError } from "@/lib/api-client";
import { formatShortDate, getInitials } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useAuth } from "@/providers/auth-provider";
import { composioService } from "@/services/composio.service";
import { gmailService } from "@/services/gmail.service";
import { useQueryClient } from "@tanstack/react-query";

export function SettingsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const gmailStatusQuery = useGmailStatus();
  const { refetch: refetchGmailStatus } = gmailStatusQuery;
  const disconnectGmail = useDisconnectGmail();

  const [isConnectingGmail, setIsConnectingGmail] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [savedReturnTo, setSavedReturnTo] = useState<string | null>(null);
  const [gmailBanner, setGmailBanner] = useState<{
    variant: "info" | "destructive";
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    const gmailState = searchParams.get("gmail");
    const rawReturnTo = searchParams.get("returnTo");
    const safeParamReturn =
      rawReturnTo && rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//")
        ? rawReturnTo
        : null;
    if (safeParamReturn) {
      setSavedReturnTo(safeParamReturn);
    }

    if (gmailState === "connected") {
      setGmailBanner({
        variant: "info",
        title: "Gmail connected",
        message: "Your Gmail account is connected.",
      });
      void refetchGmailStatus();
      router.replace("/settings");
    } else if (searchParams.get("composio") === "connected") {
      const tk = searchParams.get("toolkit");
      const connectedAccountId =
        searchParams.get("connected_account_id") || searchParams.get("connectedAccountId") || undefined;
      const statusParam = searchParams.get("status") || undefined;

      if (tk === "gmail") {
        void composioService
          .verifyGmailConnection({ connectedAccountId, status: statusParam })
          .then((verified) => {
            if (verified.connected) {
              setGmailBanner({
                variant: "info",
                title: "Gmail connected via Composio",
                message: verified.connectedEmail
                  ? `Gmail (${verified.connectedEmail}) is verified and active.`
                  : "Your Gmail account is verified and active via Composio.",
              });
            } else {
              setGmailBanner({
                variant: "destructive",
                title: "Gmail connection incomplete",
                message:
                  verified.reconnectReason ||
                  `Gmail authorization status is ${verified.status}. Please retry connecting Gmail.`,
              });
            }
            void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
            void queryClient.invalidateQueries({ queryKey: queryKeys.composio.gmailStatus });
          })
          .catch((error: unknown) => {
            setGmailBanner({
              variant: "destructive",
              title: "Gmail verification failed",
              message:
                error instanceof ApiClientError
                  ? error.message
                  : "Could not verify Gmail connection with Composio.",
            });
          });
      } else {
        setGmailBanner({
          variant: "info",
          title: "Integration connected",
          message: tk ? `${tk} is now connected via Composio.` : "Integration connected via Composio.",
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      }
      router.replace("/settings");
    } else if (searchParams.get("composio") === "error") {
      setGmailBanner({
        variant: "destructive",
        title: "Composio connection failed",
        message:
          searchParams.get("reason") || "Unable to connect integration via Composio. Please try again.",
      });
      router.replace("/settings");
    } else if (gmailState === "error") {
      setGmailBanner({
        variant: "destructive",
        title: "Connection failed",
        message:
          searchParams.get("reason") ||
          "Unable to connect Gmail. Please try again.",
      });
      router.replace("/settings");
    }
  }, [searchParams, router, refetchGmailStatus, queryClient]);

  if (gmailStatusQuery.isLoading) return <ListSkeleton rows={3} />;
  if (gmailStatusQuery.isError) {
    return (
      <ErrorState
        description={
          gmailStatusQuery.error instanceof ApiClientError
            ? gmailStatusQuery.error.message
            : "Could not load Gmail connection status from the server."
        }
        onRetry={() => void gmailStatusQuery.refetch()}
      />
    );
  }

  const gmail = gmailStatusQuery.data;
  const gmailNeedsReconnect = Boolean(gmail?.connected && gmail?.needsReconnect);
  const gmailHealthyConnected = Boolean(gmail?.connected && !gmailNeedsReconnect);
  const accountName = user?.name ?? "Mitraa User";
  const accountEmail = user?.email ?? "";
  const isGoogleUser = user?.authProvider === "GOOGLE";
  const returnTo = searchParams.get("returnTo");
  const safeReturnTo =
    (returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : null) ??
    savedReturnTo;
  const returnLabel = safeReturnTo?.startsWith("/outreach")
    ? "Return to Outreach Workspace"
    : "Return to Email Composer";

  const handleConnectGmail = async () => {
    setGmailBanner(null);
    setIsConnectingGmail(true);
    try {
      const { authorizationUrl } = await gmailService.getConnectUrl();
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(authorizationUrl);
      } catch {
        throw new Error("Received an invalid authorization URL from the server.");
      }
      if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "accounts.google.com") {
        throw new Error("Received an untrusted authorization URL from the server.");
      }
      window.location.href = parsedUrl.toString();
    } catch (error) {
      setIsConnectingGmail(false);
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to connect Gmail. Please try again.";
      setGmailBanner({
        variant: "destructive",
        title: "Unable to connect Gmail",
        message,
      });
      toast.error(message);
    }
  };

  const handleDisconnectGmail = () => {
    disconnectGmail.mutate(undefined, {
      onSuccess: () => {
        setGmailBanner({
          variant: "info",
          title: "Gmail disconnected",
          message: "Your Gmail account has been disconnected.",
        });
        toast.success("Gmail disconnected.");
      },
      onError: (err) => {
        toast.error(err instanceof ApiClientError ? err.message : "Failed to disconnect Gmail.");
      },
    });
  };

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
        description="Manage your account, Gmail connection, and session."
      />

      {gmailBanner && (
        <Alert variant={gmailBanner.variant}>
          {gmailBanner.variant === "destructive" ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-primary mt-0.5" />
          )}
          <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
            <div>
              <AlertTitle>{gmailBanner.title}</AlertTitle>
              <AlertDescription>{gmailBanner.message}</AlertDescription>
            </div>
            {safeReturnTo && (
              <Button size="sm" variant="outline" onClick={() => router.push(safeReturnTo)}>
                {returnLabel}
              </Button>
            )}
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
                <Badge variant="default">
                  {isGoogleUser ? "Google Sign-In" : "Email Account"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{accountEmail}</p>
              {user && (
                <p className="text-xs text-zinc-500">Joined {formatShortDate(user.createdAt)}</p>
              )}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.push("/profile")}>
            Edit Career Profile
          </Button>
        </CardContent>
      </Card>

      {/* Gmail & Google Account Connections */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-primary" />
                  Gmail Connection
                </CardTitle>
                <CardDescription>
                  Connect your Gmail account to create email drafts and send approved application or
                  referral emails.
                </CardDescription>
              </div>
              <Badge
                variant={gmailHealthyConnected ? "success" : "secondary"}
                className={
                  gmailNeedsReconnect
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : undefined
                }
              >
                {gmailHealthyConnected ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : gmailNeedsReconnect ? (
                  <AlertCircle className="h-3 w-3" />
                ) : (
                  <Unplug className="h-3 w-3" />
                )}
                {gmailNeedsReconnect
                  ? "Reconnect required"
                  : gmailHealthyConnected
                    ? "Connected"
                    : "Not connected"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5 text-xs">
              <p className="text-muted-foreground">
                Status:{" "}
                <span className="text-zinc-200 font-medium">
                  {gmailNeedsReconnect
                    ? "Reconnect required"
                    : gmailHealthyConnected
                      ? "Connected"
                      : "Not connected"}
                </span>
              </p>
              {gmail?.connected && gmail.gmailEmail && (
                <p className="text-muted-foreground">
                  Connected account:{" "}
                  <span className="text-zinc-200 font-medium">{gmail.gmailEmail}</span>
                </p>
              )}
              {gmailNeedsReconnect && (
                <p className="text-amber-300">
                  {gmail?.reconnectReason ||
                    "Your Gmail authorization has expired or been revoked. Please reconnect Gmail."}
                </p>
              )}
              {!gmail?.configured && !gmail?.connected && (
                <p className="text-amber-300">
                  Gmail connection is currently unavailable. Please try again later.
                </p>
              )}
              <p className="text-muted-foreground">
                Emails are sent only after you review and approve them.
              </p>
            </div>

            {gmailNeedsReconnect ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  onClick={() => void handleConnectGmail()}
                  disabled={isConnectingGmail || !gmail?.configured}
                >
                  {isConnectingGmail ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  Reconnect Gmail
                </Button>
                <Button
                  variant="outline"
                  onClick={handleDisconnectGmail}
                  disabled={disconnectGmail.isPending}
                >
                  {disconnectGmail.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Unplug className="h-4 w-4" />
                  )}
                  Disconnect Gmail
                </Button>
              </div>
            ) : gmailHealthyConnected ? (
              <Button
                variant="outline"
                onClick={handleDisconnectGmail}
                disabled={disconnectGmail.isPending}
              >
                {disconnectGmail.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unplug className="h-4 w-4" />
                )}
                Disconnect Gmail
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => void handleConnectGmail()}
                disabled={isConnectingGmail || !gmail?.configured}
              >
                {isConnectingGmail ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                Connect Gmail
              </Button>
            )}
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
                  Identity authentication is kept separate from Gmail permissions.
                </CardDescription>
              </div>
              <Badge variant={isGoogleUser ? "success" : "secondary"}>
                {isGoogleUser ? "Signed in with Google" : "Email / Password"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5 text-xs">
              <p className="text-muted-foreground">
                Sign-in email:{" "}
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
              Review what data Mitraa stores, how AI drafting uses your profile, and how optional
              Gmail permissions work.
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
