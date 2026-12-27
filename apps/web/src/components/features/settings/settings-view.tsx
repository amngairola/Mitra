"use client";

import {
  AlertCircle,
  CheckCircle2,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Shield,
  Unplug,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/shared/error-state";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDisconnectGmail, useGmailStatus } from "@/hooks/use-gmail";
import { ApiClientError } from "@/lib/api-client";
import { formatShortDate, getInitials } from "@/lib/format";
import { useAuth } from "@/providers/auth-provider";
import { gmailService } from "@/services/gmail.service";

export function SettingsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const gmailStatusQuery = useGmailStatus();
  const disconnectGmail = useDisconnectGmail();

  const [isConnectingGmail, setIsConnectingGmail] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [gmailBanner, setGmailBanner] = useState<{
    variant: "info" | "destructive";
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    const gmailState = searchParams.get("gmail");
    if (gmailState === "connected") {
      setGmailBanner({
        variant: "info",
        title: "Gmail connected",
        message: "Your Gmail account has been verified and saved with encrypted tokens.",
      });
      void gmailStatusQuery.refetch();
      router.replace("/settings");
    } else if (gmailState === "error") {
      setGmailBanner({
        variant: "destructive",
        title: "Gmail connection failed",
        message:
          searchParams.get("reason") ||
          "Could not complete Gmail authorization. Please try again.",
      });
      router.replace("/settings");
    }
  }, [searchParams, router]);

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
  const accountName = user?.name ?? "ApplyFlow User";
  const accountEmail = user?.email ?? "";
  const isGoogleUser = user?.authProvider === "GOOGLE";
  const returnTo = searchParams.get("returnTo");
  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : null;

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
          : "Could not start Gmail OAuth authorization.";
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
          message: "Stored Gmail OAuth credentials have been removed from ApplyFlow.",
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
      toast.success("Signed out and invalidated refresh session.");
      router.replace("/login");
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your authenticated account, Gmail OAuth connection, and session security."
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
                Return to Email Composer
              </Button>
            )}
          </div>
        </Alert>
      )}

      {/* Account Information */}
      <Card>
        <CardHeader>
          <CardTitle>Account Information</CardTitle>
          <CardDescription>Your ApplyFlow account details.</CardDescription>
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
                  Separate OAuth consent with tokens encrypted at rest (AES-256-GCM). Tokens are
                  never exposed to browser JavaScript.
                </CardDescription>
              </div>
              <Badge variant={gmail?.connected ? "success" : "secondary"}>
                {gmail?.connected ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <Unplug className="h-3 w-3" />
                )}
                {gmail?.connected ? "Connected" : "Not Connected"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5 text-xs">
              <p className="text-muted-foreground">
                Connected account:{" "}
                <span className="text-zinc-200 font-medium">
                  {gmail?.connected ? gmail.gmailEmail : "None"}
                </span>
              </p>
              {gmail?.connectedAt && (
                <p className="text-muted-foreground">
                  Connected on:{" "}
                  <span className="text-zinc-200">{formatShortDate(gmail.connectedAt)}</span>
                </p>
              )}
              {gmail && gmail.missingEnvVars.length > 0 && (
                <p className="text-amber-300">
                  Server Gmail OAuth is missing: {gmail.missingEnvVars.join(", ")}.
                </p>
              )}
              {gmail?.configErrors && gmail.configErrors.length > 0 && (
                <p className="text-red-300">{gmail.configErrors[0]}</p>
              )}
              {gmail?.redirectUri && (
                <p className="text-muted-foreground break-all">
                  Callback URI:{" "}
                  <code className="text-zinc-300 font-mono text-[11px]">{gmail.redirectUri}</code>
                </p>
              )}
              <p className="text-muted-foreground">
                Sending and draft creation in the Email Composer require your explicit confirmation.
              </p>
            </div>

            {gmail?.connected ? (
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

      {/* Logout */}
      <Card className="border-red-500/20">
        <CardHeader>
          <CardTitle>Session</CardTitle>
          <CardDescription>
            Sign out of ApplyFlow and invalidate your active refresh session cookie.
          </CardDescription>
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
