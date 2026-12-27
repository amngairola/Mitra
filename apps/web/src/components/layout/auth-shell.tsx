import { CheckCircle2, ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/layout/brand-logo";

interface AuthShellProps {
  children: ReactNode;
}

const HIGHLIGHTS = [
  "Track every application from Saved to Offer in one dark workspace",
  "Store referral contacts with LinkedIn and email outreach drafts",
  "Review and approve every email before sending",
];

export function AuthShell({ children }: AuthShellProps) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      {/* Left brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-sidebar p-10 lg:flex">
        <div
          className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-primary/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-orange-600/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center justify-between">
          <BrandLogo />
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground leading-tight">
            Focused job search and referral management, built for clarity.
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            ApplyFlow keeps your target roles, career profile, referral contacts, and outreach
            messages organized inside a single distraction-free dashboard.
          </p>
          <ul className="space-y-3 pt-2">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-zinc-500">
          <span>ApplyFlow</span>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Explore Dashboard
          </Link>
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <BrandLogo />
          </div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            Back to dashboard
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          {children}
        </div>

        <p className="text-center text-xs text-zinc-500">
          Keep your applications, career profile, and referral outreach organized in one place.{" "}
          <Link href="/privacy" className="text-zinc-400 underline-offset-4 hover:text-zinc-200 hover:underline">
            Privacy &amp; Security
          </Link>
        </p>
      </div>
    </div>
  );
}
