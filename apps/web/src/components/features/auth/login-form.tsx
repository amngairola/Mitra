"use client";

import { DEMO_LOGIN_CREDENTIALS, type ApiErrorResponse } from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, Loader2, Sparkles } from "lucide-react";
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
import { demoService } from "@/services/demo.service";

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/auth/")) {
    return "/dashboard";
  }
  return raw;
}

function formatMissingConfigMessage(): string {
  return "Google Sign-In is currently unavailable. Please sign in with your email and password.";
}

function mapAuthError(
  code: string | null,
  fallbackMessage: string | null,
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
        message: "We could not verify your Google account. Please try again.",
      };
    case "AccessDenied":
      return {
        title: "Google Sign-In access denied",
        message:
          "Access was denied by Google. If this app is currently in testing, ask the developer to add your Google account as an approved test user.",
      };
    case "OAuthSignin":
    case "OAuthCallbackError":
      return {
        title: "Google Sign-In failed",
        message: "Unable to sign in with Google right now. Please try again.",
      };
    case "Configuration":
      return {
        title: "Google Sign-In unavailable",
        message: formatMissingConfigMessage(),
      };
    default:
      return {
        title: "Sign-in error",
        message: fallbackMessage || "Unable to sign in. Please try again.",
      };
  }
}

interface LoginFormProps {
  isGoogleConfigured?: boolean;
}

export function LoginForm({ isGoogleConfigured = true }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession, status } = useAuth();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const nextPath = getSafeNextPath(searchParams.get("next"));

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  useEffect(() => {
    const errorCode = searchParams.get("error");
    if (errorCode) {
      setFeedback(mapAuthError(errorCode, searchParams.get("message")));
    }
  }, [searchParams]);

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
          const details = (error.details as ApiErrorResponse | undefined)?.error?.details ?? [];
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
          message: "Could not reach the Mitraa authentication server.",
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    if (isSubmitting || isGoogleLoading) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const auth = await demoService.loginAsDemo();
      setSession(auth);
      router.replace("/dashboard");
    } catch (error) {
      setFeedback({
        title: "Demo unavailable",
        message:
          error instanceof ApiClientError
            ? error.message
            : "Could not start the demo session right now.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    if (!isGoogleConfigured) {
      setFeedback({
        title: "Google Sign-In unavailable",
        message: formatMissingConfigMessage(),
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
        <CardTitle className="text-xl">Sign in to Mitraa</CardTitle>
        <CardDescription>
          Continue with Google or sign in with your Mitraa email and password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <GoogleAuthButton isLoading={isGoogleLoading} onClick={handleGoogleClick} />

        {!isGoogleConfigured && !feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>Google Sign-In unavailable</AlertTitle>
              <AlertDescription>{formatMissingConfigMessage()}</AlertDescription>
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

        <div className="space-y-3 border-t border-border pt-4">
          <p className="text-center text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Recruiter Preview
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmitting || isGoogleLoading}
              onClick={() => void handleDemoLogin()}
              className="w-full"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Explore Recruiter Demo
            </Button>
            <Button asChild variant="ghost" size="sm" className="w-full border border-border/70">
              <Link href="/guest">
                <Eye className="h-3.5 w-3.5" />
                Continue as Guest
              </Link>
            </Button>
          </div>
          <p className="text-center text-[10px] text-zinc-500">
            Demo credentials (sample data only):{" "}
            <span className="font-mono text-zinc-400">{DEMO_LOGIN_CREDENTIALS.email}</span> /{" "}
            <span className="font-mono text-zinc-400">{DEMO_LOGIN_CREDENTIALS.password}</span>
          </p>
        </div>

        <div className="flex items-center justify-center pt-1 text-xs text-muted-foreground">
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
