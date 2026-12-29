import { planTierSchema, type AuthResponse, type PublicUser } from "@applyflow/shared";
import type { AuthRepository, UserEntity } from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import {
  getDefaultTokenConfig,
  getGuestSessionTtlMs,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type TokenConfig,
} from "../../utils/authCrypto.js";
import type { GoogleTokenVerifier } from "../../utils/googleAuth.js";

function getGuestExpiryDate(user: UserEntity, tokenConfig: TokenConfig): Date | null {
  if (!user.isDemo) return null;
  return new Date(user.createdAt.getTime() + getGuestSessionTtlMs(tokenConfig));
}

function toPublicUser(
  user: UserEntity,
  avatarUrl?: string | null,
  tokenConfig: TokenConfig = getDefaultTokenConfig(),
): PublicUser {
  const isGuest = Boolean(user.isDemo);
  const guestExpiry = getGuestExpiryDate(user, tokenConfig);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    authProvider: isGuest ? "GUEST" : user.authProvider,
    ...(avatarUrl !== undefined ? { avatarUrl } : {}),
    isDemo: isGuest,
    isGuest,
    ...(isGuest && guestExpiry ? { guestExpiresAt: guestExpiry.toISOString() } : {}),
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

  private isGuestExpired(user: UserEntity): boolean {
    const expiry = getGuestExpiryDate(user, this.tokenConfig);
    return Boolean(expiry && expiry.getTime() <= Date.now());
  }

  private async issueSession(
    user: UserEntity,
    avatarUrl?: string | null,
  ): Promise<AuthSessionResult> {
    const isGuest = Boolean(user.isDemo);
    const guestExpiry = getGuestExpiryDate(user, this.tokenConfig);
    if (isGuest && guestExpiry && guestExpiry.getTime() <= Date.now()) {
      throw new AppError(
        401,
        "GUEST_SESSION_EXPIRED",
        "Your guest session has expired. Continue with Google or start a new guest session.",
      );
    }

    const accessToken = signAccessToken(
      {
        id: user.id,
        email: user.email,
        isGuest,
        ...(guestExpiry ? { guestExpiresAt: guestExpiry.getTime() } : {}),
      },
      this.tokenConfig,
    );
    const refresh = signRefreshToken(
      user.id,
      this.tokenConfig,
      guestExpiry ?? undefined,
    );

    await this.repo.storeRefreshToken({
      userId: user.id,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });

    return {
      response: {
        user: toPublicUser(user, avatarUrl, this.tokenConfig),
        accessToken,
        expiresIn: this.tokenConfig.accessExpiresIn,
      },
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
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
    let outcome: "existing" | "created" | "linked" = "existing";

    if (user) {
      if (user.isDemo) {
        throw new AppError(
          409,
          "GUEST_ACCOUNT_CONFLICT",
          "Cannot link an isolated guest workspace to a permanent Google account.",
        );
      }
      if (user.googleId && user.googleId !== identity.googleId) {
        throw new AppError(
          409,
          "GOOGLE_ACCOUNT_MISMATCH",
          "This email is already linked to a different Google account",
        );
      }
      if (!user.googleId) {
        // Safe account linking: Google verified emailVerified === true for this exact email.
        if (this.repo.linkGoogleAccount) {
          user = await this.repo.linkGoogleAccount(user.id, identity.googleId);
          outcome = "linked";
        } else {
          throw new AppError(
            409,
            "GOOGLE_ACCOUNT_MISMATCH",
            "This email cannot be linked automatically.",
          );
        }
      }
    } else {
      const createStart = performance.now();
      try {
        user = await this.repo.createUser({
          name: identity.name,
          email: identity.email,
          passwordHash: null,
          authProvider: "GOOGLE",
          googleId: identity.googleId,
        });
        outcome = "created";
      } catch (error) {
        // Guard against simultaneous first-time OAuth callback race for the same Google identity.
        if (error instanceof AppError && error.statusCode === 409) {
          const racedUser = this.repo.findUserByGoogleIdOrEmail
            ? await this.repo.findUserByGoogleIdOrEmail(identity.googleId, identity.email)
            : await this.repo.findUserByGoogleId(identity.googleId);
          if (racedUser && !racedUser.isDemo && racedUser.googleId === identity.googleId) {
            user = racedUser;
            outcome = "existing";
          } else {
            throw error;
          }
        } else {
          throw error;
        }
      }
      createMs = Math.round(performance.now() - createStart);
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

    const isGuest = Boolean(user.isDemo);
    const guestExpiry = getGuestExpiryDate(user, this.tokenConfig);
    if (isGuest && this.isGuestExpired(user)) {
      await this.repo.revokeAllUserRefreshTokens(user.id);
      throw new AppError(
        401,
        "GUEST_SESSION_EXPIRED",
        "Your guest session has expired. Continue with Google or start a new guest session.",
      );
    }

    const presentedHash = hashToken(rawRefreshToken);
    const nextAccessToken = signAccessToken(
      {
        id: user.id,
        email: user.email,
        isGuest,
        ...(guestExpiry ? { guestExpiresAt: guestExpiry.getTime() } : {}),
      },
      this.tokenConfig,
    );
    const nextRefresh = signRefreshToken(
      user.id,
      this.tokenConfig,
      guestExpiry ?? undefined,
    );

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
      throw new AppError(
        401,
        isGuest ? "GUEST_SESSION_EXPIRED" : "REFRESH_TOKEN_EXPIRED",
        isGuest
          ? "Your guest session has expired. Continue with Google or start a new guest session."
          : "Refresh token has expired",
      );
    }

    return {
      response: {
        user: toPublicUser(user, avatarUrl, this.tokenConfig),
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
    return toPublicUser(user, avatarUrl, this.tokenConfig);
  }
}
