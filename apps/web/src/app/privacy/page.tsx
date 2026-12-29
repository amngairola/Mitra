import type { Metadata } from "next";
import {
  ArrowLeft,
  Bot,
  Database,
  Lock,
  Mail,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Privacy & Security",
  description:
    "How Mitraa collects, protects, and uses your career profile, resume, AI drafting context, and optional Gmail permissions.",
};

function getPrivacyContactEmail(): string | null {
  const configured = process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL?.trim() ?? "";
  if (!configured || !configured.includes("@")) return null;
  return configured;
}

export default function PrivacyPage() {
  const supportEmail = getPrivacyContactEmail();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/dashboard" className="shrink-0">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/settings">Settings</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to App
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-orange-300">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Privacy &amp; Security
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            Your career data stays under your control
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground max-w-2xl">
            Mitraa processes career details, job postings, and outreach drafts solely to help you
            organize applications and write personalized outreach. Below is a clear summary of what
            is stored, how it is protected, and how optional integrations work.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              1. Privacy Overview
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground space-y-2">
            <p>
              Mitraa is a personal job application and referral workspace. We handle career
              information and job application data only to provide personalized organization,
              profile management, and drafting assistance inside your account.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" />
              2. Information We Collect
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Account name, email address, and career profile summary and preferences.</li>
              <li>Uploaded PDF resume files and extracted resume text.</li>
              <li>Education, skills, work experience, internships, and projects.</li>
              <li>
                Portfolio, GitHub, LinkedIn, LeetCode, Codeforces, GeeksforGeeks, and other custom
                professional links you add.
              </li>
              <li>Introduction and project walkthrough video links you choose to save.</li>
              <li>Saved job postings and referral contact records.</li>
              <li>Generated email and LinkedIn outreach drafts, plus Gmail draft/send history.</li>
              <li>
                Optional Gmail connection details required to save drafts or send emails after you
                authorize access.
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              3. How We Use Your Information
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Build and maintain your structured career profile.</li>
              <li>Analyze job descriptions to identify technical requirements.</li>
              <li>Generate personalized application, startup outreach, and founder emails.</li>
              <li>Draft referral request emails and concise LinkedIn outreach messages.</li>
              <li>Rank relevant projects, experience, skills, and links for each opportunity.</li>
              <li>Create Gmail drafts and send emails only after your explicit approval.</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-primary" />
              4. Data Protection
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
            <p>
              Mitraa implements practical safeguards across the application to protect your account
              and career data:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Account authentication and strict per-user data isolation on every request.</li>
              <li>Server-side authorization on protected API routes.</li>
              <li>Google OAuth identity verification for permanent accounts and isolated temporary sessions for Guest Mode.</li>
              <li>Gmail access credentials encrypted at rest when you connect your account.</li>
              <li>Secure session cookies handled server-side and kept inaccessible to browser scripts.</li>
              <li>Environment-based secret management so server credentials are not committed to code.</li>
              <li>Input validation, URL checks, and PDF/image upload type and size restrictions.</li>
              <li>Uploaded screenshots used for text extraction are discarded after processing.</li>
              <li>Safe error handling and redacted logging that avoid exposing sensitive data.</li>
            </ul>
            <p className="text-xs text-zinc-400">
              No online service can guarantee absolute security, and uploaded resume files are
              stored on the configured server storage until replaced rather than encrypted
              individually at rest.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="h-4 w-4 text-primary" />
              5. AI and Personal Data
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                When you generate an email or LinkedIn message, Mitraa sends only the relevant
                structured profile fields, selected job details, contact context, and active
                professional links to the configured AI model (Google Gemini).
              </li>
              <li>Raw PDF resume files and raw video files are not sent to the AI model.</li>
              <li>
                Generated drafts are always presented for your review and editing before use.
              </li>
              <li>
                Prompts and output validation are designed to prevent fabricated skills,
                experience, projects, relationships, or unverified links.
              </li>
            </ul>
            <p className="text-xs text-zinc-400">
              Third-party AI processing is governed by the terms and retention policies configured
              on your deployment&apos;s Google Gemini API account.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-primary" />
              6. Gmail Permissions
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Connecting Gmail is completely optional and separate from signing in to Mitraa.</li>
              <li>
                Permissions are requested solely to create email drafts and send emails you
                explicitly approve.
              </li>
              <li>Mitraa never sends emails automatically or reads unrelated inbox messages.</li>
              <li>You can disconnect Gmail at any time from Settings.</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
              7. Your Control Over Your Data
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Inside Mitraa, you can directly manage and remove:</p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Profile summary, preferences, skills, education, experience, and projects.</li>
              <li>Active PDF resume (uploading a new resume safely replaces and removes the old file).</li>
              <li>Professional links and video links (add, edit, deactivate, reorder, or delete).</li>
              <li>Saved jobs and referral contacts.</li>
              <li>Your optional Gmail connection from Settings.</li>
            </ul>
            <p className="text-xs text-zinc-400">
              Note: Self-service full account deletion is not yet available inside the app. Reach
              out using the contact option below if you need assistance removing your account data.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">8. Contact</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            {supportEmail ? (
              <p>
                For privacy questions or data removal requests, contact{" "}
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-medium text-primary hover:underline"
                >
                  {supportEmail}
                </a>
                .
              </p>
            ) : (
              <p>
                For privacy questions or data removal requests, reach out to the administrator or
                support contact configured for this Mitraa deployment.
              </p>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
