"use client";

import { Loader2 } from "lucide-react";
import { signOut as nextAuthSignOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ApiClientError } from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services/auth.service";

export default function GoogleAuthCompletePage() {
  const router = useRouter();
  const { setSession, clearSession } = useAuth();
  const exchangedRef = useRef(false);

  useEffect(() => {
    if (exchangedRef.current) return;
    exchangedRef.current = true;
    let cancelled = false;

    (async () => {
      try {
        const auth = await authService.exchangeGoogleSession();
        if (cancelled) return;
        setSession(auth);
        router.replace("/dashboard");
      } catch (error) {
        if (cancelled) return;
        clearSession();
        try {
          await nextAuthSignOut({ redirect: false });
        } catch {
          // Ignore cleanup errors.
        }
        if (cancelled) return;

        if (error instanceof ApiClientError) {
          const params = new URLSearchParams({
            error: error.code,
            message: error.message,
          });
          router.replace(`/login?${params.toString()}`);
          return;
        }

        router.replace(
          "/login?error=GOOGLE_EXCHANGE_FAILED&message=Unable+to+complete+Google+Sign-In.",
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router, setSession, clearSession]);

  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-10 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <h2 className="text-base font-semibold text-foreground">Completing Google Sign-In</h2>
      <p className="text-xs text-muted-foreground">
        Verifying your identity with ApplyFlow and securing your session…
      </p>
    </div>
  );
}
