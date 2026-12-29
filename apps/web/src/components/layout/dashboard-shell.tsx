"use client";

import { ArrowRight, Mail, Menu, Plus, Sparkles } from "lucide-react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { GuestUpgradeProvider, useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Sidebar } from "@/components/layout/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/providers/auth-provider";

interface DashboardShellProps {
  children: ReactNode;
}

function DashboardShellInner({ children }: DashboardShellProps) {
  const { user } = useAuth();
  const { isGuest, promptGuestUpgrade } = useGuestGuard();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const handleUpgradeWithGoogle = async () => {
    setConnectingGoogle(true);
    try {
      await signIn("google", { callbackUrl: "/auth/google/complete" });
    } catch {
      setConnectingGoogle(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop sidebar */}
      <div className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-64 lg:flex-col z-30">
        <Sidebar />
      </div>

      {/* Mobile slide-over navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-64 shadow-2xl">
            <Sidebar
              showCloseButton
              onClose={() => setMobileMenuOpen(false)}
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0 overflow-x-clip">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-background/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="lg:hidden">
              <BrandLogo />
            </div>
            {(user?.isGuest || user?.isDemo) && (
              <Badge variant="warning" className="hidden sm:inline-flex gap-1 text-[11px]">
                <Sparkles className="h-3 w-3" />
                Demo Mode
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/emails">
                <Mail className="h-3.5 w-3.5" />
                Composer
              </Link>
            </Button>
            {isGuest ? (
              <Button
                size="sm"
                onClick={() => promptGuestUpgrade("Saving permanent job applications")}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Job
              </Button>
            ) : (
              <Button size="sm" asChild>
                <Link href="/jobs?add=1">
                  <Plus className="h-3.5 w-3.5" />
                  Add Job
                </Link>
              </Button>
            )}
          </div>
        </header>

        {isGuest && (
          <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
              <p className="leading-relaxed">
                <strong className="font-semibold text-amber-200">Demo Mode</strong> — Exploring an
                isolated sample workspace. Sign in with Google to save your own applications,
                resume, and AI outreach.
              </p>
              <Button
                type="button"
                size="sm"
                className="h-7 shrink-0 text-xs"
                disabled={connectingGoogle}
                onClick={() => void handleUpgradeWithGoogle()}
              >
                {connectingGoogle ? "Connecting…" : "Continue with Google"}
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>

        <footer className="border-t border-border/70 px-4 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
            <span>Mitraa — Job application &amp; professional networking workspace</span>
            <Link href="/privacy" className="hover:text-zinc-300 transition-colors">
              Privacy &amp; Security
            </Link>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: DashboardShellProps) {
  return (
    <GuestUpgradeProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </GuestUpgradeProvider>
  );
}
