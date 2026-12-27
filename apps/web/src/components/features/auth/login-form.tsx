"use client";

import type { ApiErrorResponse } from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { GoogleAuthButton } from "@/components/features/auth/google-auth-button";
import { FormFieldError } from "@/components/shared/form-field-error";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError } from "@/lib/api-client";
import { loginSchema, type LoginFormValues } from "@/lib/schemas/auth.schema";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services/auth.service";

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/auth/")) {
    return "/dashboard";
  }
  return raw;
}

function formatMissingConfigMessage(missingVars: string[]): string {
  if (missingVars.length > 0) {
    return `Missing server OAuth configuration: ${missingVars.join(", ")}.`;
  }
  return "Missing server OAuth configuration (AUTH_SECRET, AUTH_GOOGLE_ID, or AUTH_GOOGLE_SECRET).";
}

function mapAuthError(
  code: string | null,
  fallbackMessage: string | null,
  missingGoogleEnvVars: string[],
): {
  title: string;
  message: string;
} {
  switch (code) {
    case "ACCOUNT_EXISTS_WITH_PASSWORD":
      return {
        title: "Account already exists",
        message:
          fallbackMessage ||
          "An account with this email already exists. Please sign in with your email and password.",
      };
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
        message: fallbackMessage || "Google identity could not be verified. Please try again.",
      };
    case "AccessDenied":
    case "OAuthSignin":
    case "OAuthCallbackError":
      return {
        title: "Google Sign-In failed",
        message: "Google OAuth could not complete. Check your configuration or try again.",
      };
    case "Configuration":
      return {
        title: "Google Sign-In not configured",
        message: formatMissingConfigMessage(missingGoogleEnvVars),
      };
    default:
      return {
        title: "Sign-in error",
        message: fallbackMessage || "Unable to sign in. Please try again.",
      };
  }
}

interface LoginFormProps {
  missingGoogleEnvVars?: string[];
}

export function LoginForm({ missingGoogleEnvVars = [] }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession, status } = useAuth();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const nextPath = getSafeNextPath(searchParams.get("next"));
  const isGoogleConfigured = missingGoogleEnvVars.length === 0;

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  useEffect(() => {
    const errorCode = searchParams.get("error");
    if (errorCode) {
      setFeedback(mapAuthError(errorCode, searchParams.get("message"), missingGoogleEnvVars));
    }
  }, [searchParams, missingGoogleEnvVars]);

  const {
    register,
    control,
    setError,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberMe: true,
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    if (isSubmitting || isGoogleLoading) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const auth = await authService.login({
        email: values.email,
        password: values.password,
      });
      setSession(auth);
      router.replace(nextPath);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 400 && error.code === "VALIDATION_ERROR") {
          const details = (error.details as ApiErrorResponse | undefined)?.error.details ?? [];
          let mappedFieldError = false;
          for (const item of details) {
            if (item.field === "email" || item.field === "password") {
              setError(item.field, { type: "server", message: item.message });
              mappedFieldError = true;
            }
          }
          if (mappedFieldError) return;
        }
        setFeedback({
          title: error.status >= 500 ? "Service unavailable" : "Unable to sign in",
          message: error.message,
        });
      } else {
        setFeedback({
          title: "Connection error",
          message: "Could not reach the ApplyFlow authentication server.",
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    if (!isGoogleConfigured) {
      setFeedback({
        title: "Google Sign-In not configured",
        message: formatMissingConfigMessage(missingGoogleEnvVars),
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

  return (
    <Card className="border-border bg-card">
      <CardHeader className="space-y-1.5">
        <CardTitle className="text-xl">Sign in to ApplyFlow</CardTitle>
        <CardDescription>
          Continue with Google or sign in with your ApplyFlow email and password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <GoogleAuthButton isLoading={isGoogleLoading} onClick={handleGoogleClick} />

        {!isGoogleConfigured && !feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>Google Sign-In not configured</AlertTitle>
              <AlertDescription>{formatMissingConfigMessage(missingGoogleEnvVars)}</AlertDescription>
            </div>
          </Alert>
        )}

        <div className="relative flex items-center gap-3 text-xs text-zinc-500">
          <div className="h-px flex-1 bg-border" />
          <span className="uppercase tracking-wider">or with email</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>{feedback.title}</AlertTitle>
              <AlertDescription>{feedback.message}</AlertDescription>
            </div>
          </Alert>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              {...register("email")}
            />
            <FormFieldError message={errors.email?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="login-password">Password</Label>
            <Input
              id="login-password"
              type="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              {...register("password")}
            />
            <FormFieldError message={errors.password?.message} />
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <Controller
                control={control}
                name="rememberMe"
                render={({ field }) => (
                  <Checkbox
                    id="remember-me"
                    checked={Boolean(field.value)}
                    onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                  />
                )}
              />
              <Label htmlFor="remember-me" className="text-xs font-normal text-muted-foreground">
                Keep me signed in on this device
              </Label>
            </div>
          </div>

          <Button type="submit" className="w-full h-10" disabled={isSubmitting || isGoogleLoading}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign In
          </Button>
        </form>

        <div className="flex items-center justify-center pt-2 text-xs text-muted-foreground">
          <span>
            New here?{" "}
            <Link href="/register" className="font-medium text-primary hover:underline">
              Create an account
            </Link>
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
