import { z } from "zod";

export const authProviderSchema = z.enum(["EMAIL", "GOOGLE", "GUEST"]);
export type AuthProvider = z.infer<typeof authProviderSchema>;

export const GUEST_UPGRADE_PROMPT_MESSAGE =
  "Create your free account with Google to unlock this feature and save your progress.";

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
  isGuest?: boolean;
  guestExpiresAt?: string | null;
  planTier?: PlanTier;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: PublicUser;
  accessToken: string;
  expiresIn: string;
}
