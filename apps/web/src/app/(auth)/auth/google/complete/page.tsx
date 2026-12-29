"use client";

import { AlertCircle, ArrowLeft, Eye, Loader2, RefreshCw } from "lucide-react";
import { signIn, signOut as nextAuthSignOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/lib/api-client";
import {
  clearSingleFlightGoogleExchange,
  runSingleFlightGoogleExchange,
} from "@/lib/single-flight-google";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services/auth.service";

type CompletionPhase = "verifying" | "securing" | "redirecting" | "error";

const RETRY_WITH_OAUTH_CODES = new Set([
  "MISSING_GOOGLE_ID_TOKEN",
  "INVALID_GOOGLE_TOKEN",
  "GOOGLE_EMAIL_NOT_VERIFIED",
  "GOOGLE_ACCOUNT_MISMATCH",
]);

export default function GoogleAuthCompletePage() {
  const router = useRouter();
  const { setSession, clearSession } = useAuth();
  const [phase, setPhase] = useState<CompletionPhase>("verifying");
  const [statusLabel, setStatusLabel] = useState("Verifying your identity...");
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    requiresFreshOAuth: boolean;
  } | null>(null);
  const [isGuestStarting, setIsGuestStarting] = useState(false);

  const runExchange = useCallback(
    async (isActive: () => boolean) => {
      setErrorState(null);
      setPhase("verifying");
      setStatusLabel("Verifying your identity...");

      const securingTimer = setTimeout(() => {
        if (isActive()) {
          setPhase("securing");
          setStatusLabel("Securing your session...");
        }
      }, 900);

      try {
        const auth = await runSingleFlightGoogleExchange(() =>
          authService.exchangeGoogleSession(),
        );
        clearTimeout(securingTimer);
        if (!isActive()) return;

        setPhase("redirecting");
        setStatusLabel("Redirecting to Mitraa...");
        clearSingleFlightGoogleExchange();
        setSession(auth);
        router.replace("/dashboard");
      } catch (error) {
        clearTimeout(securingTimer);
        if (!isActive()) return;

        clearSingleFlightGoogleExchange();
        clearSession();

        const code = error instanceof ApiClientError ? error.code : "GOOGLE_EXCHANGE_FAILED";
        const message =
          error instanceof ApiClientError
            ? error.message
            : "Unable to complete Google Sign-In. Please try again.";
        const requiresFreshOAuth = RETRY_WITH_OAUTH_CODES.has(code);

        if (requiresFreshOAuth) {
          try {
            await nextAuthSignOut({ redirect: false });
          } catch {
            // Ignore cleanup errors.
          }
          if (!isActive()) return;
        }

        setPhase("error");
        setErrorState({ code, message, requiresFreshOAuth });
      }
    },
    [router, setSession, clearSession],
  );

  useEffect(() => {
    let active = true;
    void runExchange(() => active);
    return () => {
      active = false;
    };
  }, [runExchange]);

  const handleRetry = async () => {
    if (errorState?.requiresFreshOAuth) {
      setPhase("verifying");
      setStatusLabel("Connecting to Google...");
      setErrorState(null);
      await signIn("google", { callbackUrl: "/auth/google/complete" });
      return;
    }
    await runExchange(() => true);
  };

  const handleContinueAsGuest = async () => {
    setIsGuestStarting(true);
    try {
      const auth = await authService.continueAsGuest();
      setSession(auth);
      router.replace("/dashboard");
    } catch (error) {
      setIsGuestStarting(false);
      setErrorState({
        code: error instanceof ApiClientError ? error.code : "GUEST_UNAVAILABLE",
        message:
          error instanceof ApiClientError
            ? error.message
            : "Could not start Guest Mode right now. Please try again.",
        requiresFreshOAuth: false,
      });
    }
  };

  if (phase === "error" && errorState) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-border bg-card p-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
          <AlertCircle className="h-5 w-5" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-foreground">
            Could not complete Google Sign-In
          </h2>
          <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
            {errorState.message}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button size="sm" onClick={() => void handleRetry()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.replace("/login")}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={isGuestStarting}
            onClick={() => void handleContinueAsGuest()}
          >
            {isGuestStarting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            Continue as Guest
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-10 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <h2 className="text-base font-semibold text-foreground">Completing Google Sign-In</h2>
      <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
        {statusLabel}
      </p>
    </div>
  );
}
