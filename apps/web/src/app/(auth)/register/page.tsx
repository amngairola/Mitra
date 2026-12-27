import type { Metadata } from "next";
import { isGoogleAuthConfigured } from "@/auth";
import { RegisterForm } from "@/components/features/auth/register-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create Account",
};

export default function RegisterPage() {
  const configured = isGoogleAuthConfigured();

  return <RegisterForm isGoogleConfigured={configured} />;
}
