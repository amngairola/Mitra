import type { Metadata } from "next";
import { Suspense } from "react";
import { isGoogleAuthConfigured } from "@/auth";
import { LoginForm } from "@/components/features/auth/login-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign In",
};

export default function LoginPage() {
  const configured = isGoogleAuthConfigured();

  return (
    <Suspense fallback={<div className="h-96 rounded-xl border border-border bg-card animate-pulse" />}>
      <LoginForm isGoogleConfigured={configured} />
    </Suspense>
  );
}
