import type { Metadata } from "next";
import { Suspense } from "react";
import { getMissingGoogleAuthEnvVars } from "@/auth";
import { LoginForm } from "@/components/features/auth/login-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign In",
};

export default function LoginPage() {
  const missingGoogleEnvVars = getMissingGoogleAuthEnvVars();

  return (
    <Suspense fallback={<div className="h-96 rounded-xl border border-border bg-card animate-pulse" />}>
      <LoginForm missingGoogleEnvVars={missingGoogleEnvVars} />
    </Suspense>
  );
}
