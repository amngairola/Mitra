"use client";

import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { MitraaIcon } from "@/components/layout/mitraa-icon";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/providers/auth-provider";

const AUTH_ROUTES = ["/login", "/register", "/auth/"];

export function AuthGuard({ children }: { children: ReactNode }) {
  const { status, authError, sessionExpiredCode, explicitLogout, retrySessionRestore } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const isAuthRoute = AUTH_ROUTES.some((prefix) => pathname?.startsWith(prefix));

  useEffect(() => {
    if (status === "unauthenticated" && !isAuthRoute) {
      const params = new URLSearchParams();
      if (sessionExpiredCode) {
        params.set("error", sessionExpiredCode);
      }
      if (!explicitLogout && pathname && pathname !== "/") {
        params.set("next", pathname);
      }
      const query = params.toString();
      router.replace(query ? `/login?${query}` : "/login");
    }
  }, [status, sessionExpiredCode, explicitLogout, isAuthRoute, pathname, router]);

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 text-[#0b132b] shadow-lg shadow-orange-500/20 animate-pulse">
            <MitraaIcon className="h-6 w-6" />
          </div>
          <span className="font-medium text-zinc-300">Mitraa</span>
          <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            Verifying your session…
          </span>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex max-w-sm flex-col items-center gap-4 rounded-xl border border-border bg-card p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Connection interrupted</h2>
            <p className="text-xs text-muted-foreground">
              {authError || "Unable to reach the server to restore your session."}
            </p>
          </div>
          <Button size="sm" onClick={() => void retrySessionRestore()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return null;
  }

  return <>{children}</>;
}
