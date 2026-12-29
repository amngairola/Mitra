"use client";

import { AlertCircle, ArrowRight, Eye, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { GoogleAuthButton } from "@/components/features/auth/google-auth-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiClientError } from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services/auth.service";

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/auth/")) {
    return "/dashboard";
  }
  return raw;
}

function formatMissingConfigMessage(): string {
  return "Google Sign-In is temporarily unavailable on this environment. You can continue exploring Mitraa as a Guest.";
}

function mapAuthError(
  code: string | null,
  fallbackMessage: string | null,
): {
  title: string;
  message: string;
} {
  switch (code) {
    case "GOOGLE_ACCOUNT_MISMATCH":
      return {
        title: "Google account mismatch",
        message:
          fallbackMessage || "This email is already linked to a different Google account.",
      };
    case "GOOGLE_EMAIL_NOT_VERIFIED":
      return {
        title: "Email not verified",
        message:
          fallbackMessage || "Your Google account email must be verified before signing in.",
      };
    case "INVALID_GOOGLE_TOKEN":
    case "MISSING_GOOGLE_ID_TOKEN":
      return {
        title: "Google verification failed",
        message: "We could not verify your Google account. Please try again.",
      };
    case "GOOGLE_VERIFICATION_TIMEOUT":
    case "GOOGLE_EXCHANGE_TIMEOUT":
    case "GATEWAY_TIMEOUT":
      return {
        title: "Sign-in timed out",
        message:
          fallbackMessage || "The authentication server took too long to respond. Please try again.",
      };
    case "GUEST_SESSION_EXPIRED":
      return {
        title: "Guest session expired",
        message:
          "Your temporary guest session has expired. Continue with Google for a permanent account or start a fresh guest session.",
      };
    case "AccessDenied":
      return {
        title: "Google Sign-In cancelled or denied",
        message:
          "Google sign-in was cancelled or access was denied. If this app is currently in testing, ask the developer to add your Google account as an approved test user.",
      };
    case "OAuthSignin":
    case "OAuthCallbackError":
      return {
        title: "Google Sign-In failed",
        message: "Unable to sign in with Google right now. Please try again.",
      };
    case "Configuration":
      return {
        title: "Google Sign-In unavailable",
        message: formatMissingConfigMessage(),
      };
    default:
      return {
        title: "Sign-in error",
        message: fallbackMessage || "Unable to sign in. Please try again.",
      };
  }
}

interface LoginFormProps {
  isGoogleConfigured?: boolean;
}

export function LoginForm({ isGoogleConfigured = true }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession, status } = useAuth();

  const [isGuestLoading, setIsGuestLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const nextPath = getSafeNextPath(searchParams.get("next"));

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  useEffect(() => {
    const errorCode = searchParams.get("error");
    if (errorCode) {
      setFeedback(mapAuthError(errorCode, searchParams.get("message")));
    }
  }, [searchParams]);

  const handleGuestClick = async () => {
    if (isGuestLoading || isGoogleLoading) return;
    setFeedback(null);
    setIsGuestLoading(true);
    try {
      const auth = await authService.continueAsGuest();
      setSession(auth);
      router.replace("/dashboard");
    } catch (error) {
      setFeedback({
        title: "Guest mode unavailable",
        message:
          error instanceof ApiClientError
            ? error.message
            : "Could not launch a guest workspace right now. Please try again.",
      });
    } finally {
      setIsGuestLoading(false);
    }
  };

  const handleGoogleClick = async () => {
    if (isGuestLoading || isGoogleLoading) return;
    if (!isGoogleConfigured) {
      setFeedback({
        title: "Google Sign-In unavailable",
        message: formatMissingConfigMessage(),
      });
      return;
    }
    setFeedback(null);
    setIsGoogleLoading(true);
    try {
      await signIn("google", { callbackUrl: "/auth/google/complete" });
    } catch {
      setIsGoogleLoading(false);
      setFeedback({
        title: "Google Sign-In failed",
        message: "Could not start Google authentication. Please try again.",
      });
    }
  };

  const busy = isGuestLoading || isGoogleLoading;

  return (
    <Card className="border-border bg-card shadow-xl shadow-black/25">
      <CardHeader className="space-y-2 pb-4">
        <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-orange-300">
          <Sparkles className="h-3 w-3 text-primary" />
          One-Click Access
        </div>
        <CardTitle className="text-2xl tracking-tight">Welcome to Mitraa</CardTitle>
        <CardDescription className="leading-relaxed">
          Sign in with Google to save your career profile, job pipeline, and outreach templates, or
          explore immediately as a Guest.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>{feedback.title}</AlertTitle>
              <AlertDescription>{feedback.message}</AlertDescription>
            </div>
          </Alert>
        )}

        {!isGoogleConfigured && !feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>Google Sign-In unavailable</AlertTitle>
              <AlertDescription>{formatMissingConfigMessage()}</AlertDescription>
            </div>
          </Alert>
        )}

        <div className="space-y-3">
          <GoogleAuthButton
            label={isGoogleLoading ? "Connecting to Google…" : "Continue with Google"}
            isLoading={isGoogleLoading}
            disabled={isGuestLoading}
            onClick={handleGoogleClick}
          />

          <div className="relative flex items-center gap-3 py-1 text-[11px] text-zinc-500">
            <div className="h-px flex-1 bg-border" />
            <span className="uppercase tracking-wider">or explore first</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full h-11 bg-[#121216] hover:bg-[#1a1a20] justify-between px-4"
            disabled={busy}
            onClick={() => void handleGuestClick()}
          >
            <span className="inline-flex items-center gap-2">
              {isGuestLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              ) : (
                <Eye className="h-4 w-4 text-primary" />
              )}
              <span>{isGuestLoading ? "Preparing Guest Workspace…" : "Continue as Guest"}</span>
            </span>
            <ArrowRight className="h-4 w-4 text-zinc-400" />
          </Button>
        </div>

        <div className="rounded-xl border border-border/80 bg-[#111114] p-3.5 space-y-1.5 text-xs text-muted-foreground">
          <p className="flex items-center gap-1.5 font-medium text-zinc-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            Identity-only Google Sign-In &amp; Isolated Guest Demo
          </p>
          <p className="leading-relaxed">
            Google Sign-In uses only your basic profile (<code className="text-[11px] text-zinc-300">openid email profile</code>)
            and never accesses your Gmail inbox. Guest mode opens a temporary isolated workspace with
            realistic sample applications, referrals, and outreach drafts.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
