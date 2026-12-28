import { z } from "zod";

export const authProviderSchema = z.enum(["EMAIL", "GOOGLE"]);
export type AuthProvider = z.infer<typeof authProviderSchema>;

export const registerRequestSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters")
    .regex(/[A-Z]/, "Password must include at least one uppercase letter")
    .regex(/[a-z]/, "Password must include at least one lowercase letter")
    .regex(/[0-9]/, "Password must include at least one number"),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(255),
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const googleAuthRequestSchema = z.object({
  idToken: z.string().trim().min(10, "Google ID token is required"),
});
export type GoogleAuthRequest = z.infer<typeof googleAuthRequestSchema>;

export const refreshTokenRequestSchema = z
  .object({
    refreshToken: z.string().trim().min(10).optional(),
  })
  .optional();
export type RefreshTokenRequest = z.infer<typeof refreshTokenRequestSchema>;

export const planTierSchema = z.enum(["FREE", "PRO", "BUSINESS"]);
export type PlanTier = z.infer<typeof planTierSchema>;

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  authProvider: AuthProvider;
  avatarUrl?: string | null;
  isDemo?: boolean;
  planTier?: PlanTier;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: PublicUser;
  accessToken: string;
  expiresIn: string;
}
