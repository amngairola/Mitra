import "next-auth/jwt";

declare module "next-auth/jwt" {
  interface JWT {
    /**
     * Server-side only Google ID token held briefly in the encrypted HttpOnly Auth.js JWT
     * until /api/auth/backend-google exchanges it with the Express backend.
     * NEVER copied into the client-visible session object.
     */
    googleIdToken?: string;
  }
}
