import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

export const REQUIRED_GOOGLE_AUTH_ENV_VARS = [
  "AUTH_SECRET",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
] as const;

export function getMissingGoogleAuthEnvVars(): string[] {
  const missing: string[] = [];
  if (!process.env.AUTH_SECRET?.trim()) missing.push("AUTH_SECRET");
  if (!process.env.AUTH_GOOGLE_ID?.trim()) missing.push("AUTH_GOOGLE_ID");
  if (!process.env.AUTH_GOOGLE_SECRET?.trim()) missing.push("AUTH_GOOGLE_SECRET");
  return missing;
}

export function isGoogleAuthConfigured(): boolean {
  return getMissingGoogleAuthEnvVars().length === 0;
}

const googleClientId = process.env.AUTH_GOOGLE_ID?.trim() || "";
const googleClientSecret = process.env.AUTH_GOOGLE_SECRET?.trim() || "";

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: {
    strategy: "jwt",
    // Short lifetime: the Auth.js cookie is only a temporary OAuth handoff bridge
    // and is cleared immediately after POST /api/auth/backend-google completes.
    maxAge: 60 * 10,
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers:
    googleClientId && googleClientSecret
      ? [
          Google({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            authorization: {
              params: {
                // Identity ONLY — never request Gmail scopes during Sign-In.
                scope: "openid email profile",
                prompt: "select_account",
              },
            },
          }),
        ]
      : [],
  callbacks: {
    async jwt({ token, account }) {
      if (account?.provider === "google" && account.id_token) {
        token.googleIdToken = account.id_token;
        console.info("[nextauth.jwt] Captured Google ID token for backend exchange");
      }
      return token;
    },
    async session({ session }) {
      // Intentionally do NOT attach Google access tokens, refresh tokens, or ID tokens.
      return session;
    },
  },
});
