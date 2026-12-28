import { planTierSchema, type AuthResponse, type PublicUser } from "@applyflow/shared";
import type { AuthRepository, UserEntity } from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import {
  getDefaultTokenConfig,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
  type TokenConfig,
} from "../../utils/authCrypto.js";
import type { GoogleTokenVerifier } from "../../utils/googleAuth.js";

function toPublicUser(user: UserEntity, avatarUrl?: string | null): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    authProvider: user.authProvider,
    ...(avatarUrl !== undefined ? { avatarUrl } : {}),
    isDemo: Boolean(user.isDemo),
    planTier: planTierSchema.safeParse(user.planTier).success
      ? planTierSchema.parse(user.planTier)
      : "FREE",
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export interface AuthSessionResult {
  response: AuthResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly googleVerifier: GoogleTokenVerifier,
    private readonly tokenConfig: TokenConfig = getDefaultTokenConfig(),
  ) {}

  async issueSessionForUser(user: UserEntity, avatarUrl?: string | null): Promise<AuthSessionResult> {
    return this.issueSession(user, avatarUrl);
  }

  private async issueSession(
    user: UserEntity,
    avatarUrl?: string | null,
  ): Promise<AuthSessionResult> {
    const accessToken = signAccessToken({ id: user.id, email: user.email }, this.tokenConfig);
    const refresh = signRefreshToken(user.id, this.tokenConfig);

    await this.repo.storeRefreshToken({
      userId: user.id,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });

    return {
      response: {
        user: toPublicUser(user, avatarUrl),
        accessToken,
        expiresIn: this.tokenConfig.accessExpiresIn,
      },
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthSessionResult> {
    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repo.createUser({
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash,
      authProvider: "EMAIL",
    });

    return this.issueSession(user);
  }

  async login(input: { email: string; password: string }): Promise<AuthSessionResult> {
    const user = await this.repo.findUserByEmail(input.email);
    if (!user || !user.passwordHash) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const isValid = await verifyPassword(input.password, user.passwordHash);
    if (!isValid) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    return this.issueSession(user);
  }

  async authenticateWithGoogle(idToken: string): Promise<AuthSessionResult> {
    const totalStart = performance.now();
    const verifyStart = performance.now();
    const identity = await this.googleVerifier(idToken);
    const verifyMs = Math.round(performance.now() - verifyStart);

    if (!identity.emailVerified) {
      throw new AppError(
        403,
        "GOOGLE_EMAIL_NOT_VERIFIED",
        "Your Google account email must be verified before signing in",
      );
    }

    const lookupStart = performance.now();
    let user = this.repo.findUserByGoogleIdOrEmail
      ? await this.repo.findUserByGoogleIdOrEmail(identity.googleId, identity.email)
      : (await this.repo.findUserByGoogleId(identity.googleId)) ??
        (await this.repo.findUserByEmail(identity.email));
    const lookupMs = Math.round(performance.now() - lookupStart);

    let createMs = 0;
    let outcome: "existing" | "created" = "existing";

    if (user) {
      if (user.googleId && user.googleId !== identity.googleId) {
        throw new AppError(
          409,
          "GOOGLE_ACCOUNT_MISMATCH",
          "This email is already linked to a different Google account",
        );
      }
      if (!user.googleId) {
        // Never silently link an existing password-based account to a Google identity.
        throw new AppError(
          409,
          "ACCOUNT_EXISTS_WITH_PASSWORD",
          "An account with this email already exists. Please sign in with your password instead.",
        );
      }
    } else {
      const createStart = performance.now();
      user = await this.repo.createUser({
        name: identity.name,
        email: identity.email,
        passwordHash: null,
        authProvider: "GOOGLE",
        googleId: identity.googleId,
      });
      createMs = Math.round(performance.now() - createStart);
      outcome = "created";
    }

    const sessionStart = performance.now();
    const session = await this.issueSession(user, identity.avatarUrl ?? null);
    const sessionMs = Math.round(performance.now() - sessionStart);
    const totalMs = Math.round(performance.now() - totalStart);

    console.info(
      `[auth.google] timing outcome=${outcome} verifyMs=${verifyMs} lookupMs=${lookupMs} createMs=${createMs} sessionMs=${sessionMs} totalMs=${totalMs}`,
    );

    return session;
  }

  async refresh(rawRefreshToken: string, avatarUrl?: string | null): Promise<AuthSessionResult> {
    let payload;
    try {
      payload = verifyRefreshToken(rawRefreshToken, this.tokenConfig);
    } catch {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired");
    }

    const user = await this.repo.findUserById(payload.sub);
    if (!user) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Associated user no longer exists");
    }

    const presentedHash = hashToken(rawRefreshToken);
    const nextAccessToken = signAccessToken({ id: user.id, email: user.email }, this.tokenConfig);
    const nextRefresh = signRefreshToken(user.id, this.tokenConfig);

    const rotation = await this.repo.rotateRefreshToken({
      currentTokenHash: presentedHash,
      expectedUserId: user.id,
      nextTokenHash: nextRefresh.tokenHash,
      nextExpiresAt: nextRefresh.expiresAt,
    });

    if (rotation.status === "not_found") {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token was not recognized");
    }

    if (rotation.status === "reused") {
      throw new AppError(
        401,
        "REFRESH_TOKEN_REUSED",
        "Refresh token has already been revoked; please sign in again",
      );
    }

    if (rotation.status === "expired") {
      throw new AppError(401, "REFRESH_TOKEN_EXPIRED", "Refresh token has expired");
    }

    return {
      response: {
        user: toPublicUser(user, avatarUrl),
        accessToken: nextAccessToken,
        expiresIn: this.tokenConfig.accessExpiresIn,
      },
      refreshToken: nextRefresh.token,
      refreshExpiresAt: nextRefresh.expiresAt,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (rawRefreshToken) {
      await this.repo.revokeRefreshToken(hashToken(rawRefreshToken));
    }
  }

  async getCurrentUser(userId: string, avatarUrl?: string | null): Promise<PublicUser> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "Authenticated user was not found");
    }
    return toPublicUser(user, avatarUrl);
  }
}
