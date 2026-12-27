"use client";

import type { ApiErrorResponse } from "@applyflow/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { registerSchema, type RegisterFormValues } from "@/lib/schemas/auth.schema";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services/auth.service";

interface RegisterFormProps {
  missingGoogleEnvVars?: string[];
}

export function RegisterForm({ missingGoogleEnvVars = [] }: RegisterFormProps) {
  const router = useRouter();
  const { setSession } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);
  const isGoogleConfigured = missingGoogleEnvVars.length === 0;

  const {
    register,
    control,
    setError,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      confirmPassword: "",
      acceptTerms: false,
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    if (isSubmitting || isGoogleLoading) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const auth = await authService.register({
        name: values.fullName,
        email: values.email,
        password: values.password,
      });
      setSession(auth);
      router.replace("/dashboard");
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 400 && error.code === "VALIDATION_ERROR") {
          const details = (error.details as ApiErrorResponse | undefined)?.error.details ?? [];
          let mappedFieldError = false;
          for (const item of details) {
            if (item.field === "name") {
              setError("fullName", { type: "server", message: item.message });
              mappedFieldError = true;
            } else if (item.field === "email" || item.field === "password") {
              setError(item.field, { type: "server", message: item.message });
              mappedFieldError = true;
            }
          }
          if (mappedFieldError) return;
        }
        setFeedback({
          title: error.status >= 500 ? "Service unavailable" : "Registration failed",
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
        message: `Missing server OAuth configuration: ${missingGoogleEnvVars.join(", ")}.`,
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
        title: "Google Sign-Up failed",
        message: "Could not start Google authentication. Please try again.",
      });
    }
  };

  return (
    <Card className="border-border bg-card">
      <CardHeader className="space-y-1.5">
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>
          Sign up with Google or register with your email address to get started.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <GoogleAuthButton
          label="Sign up with Google"
          isLoading={isGoogleLoading}
          onClick={handleGoogleClick}
        />

        {!isGoogleConfigured && !feedback && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <AlertTitle>Google Sign-In not configured</AlertTitle>
              <AlertDescription>
                {`Missing server OAuth configuration: ${missingGoogleEnvVars.join(", ")}.`}
              </AlertDescription>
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
            <Label htmlFor="reg-name">Full name</Label>
            <Input id="reg-name" placeholder="Your full name" {...register("fullName")} />
            <FormFieldError message={errors.fullName?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email">Email</Label>
            <Input
              id="reg-email"
              type="email"
              placeholder="you@example.com"
              {...register("email")}
            />
            <FormFieldError message={errors.email?.message} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reg-password">Password</Label>
              <Input
                id="reg-password"
                type="password"
                placeholder="8+ chars, A-Z, a-z, 0-9"
                {...register("password")}
              />
              <FormFieldError message={errors.password?.message} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-confirm">Confirm password</Label>
              <Input
                id="reg-confirm"
                type="password"
                placeholder="Repeat password"
                {...register("confirmPassword")}
              />
              <FormFieldError message={errors.confirmPassword?.message} />
            </div>
          </div>

          <div>
            <div className="flex items-start gap-2.5">
              <Controller
                control={control}
                name="acceptTerms"
                render={({ field }) => (
                  <Checkbox
                    id="accept-terms"
                    checked={Boolean(field.value)}
                    onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                    className="mt-0.5"
                  />
                )}
              />
              <Label
                htmlFor="accept-terms"
                className="text-xs font-normal leading-relaxed text-muted-foreground"
              >
                I agree to create an ApplyFlow account with these details.
              </Label>
            </div>
            <FormFieldError message={errors.acceptTerms?.message} />
          </div>

          <Button type="submit" className="w-full h-10" disabled={isSubmitting || isGoogleLoading}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Account
          </Button>
        </form>

        <div className="flex items-center justify-center pt-2 text-xs text-muted-foreground">
          <span>
            Already registered?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
