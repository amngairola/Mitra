import crypto from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: "access";
  isGuest?: boolean;
  guestExpiresAt?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: "refresh";
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/i.exec(duration.trim());
  if (!match) {
    throw new Error(`Unsupported duration format: ${duration}`);
  }
  const amount = Number(match[1]);
  const unit = (match[2] ?? "s").toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return amount * (multipliers[unit] ?? 1_000);
}

export interface TokenConfig {
  accessSecret: string;
  refreshSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
  guestSessionTtl?: string;
}

export function getGuestSessionTtlMs(config: TokenConfig = getDefaultTokenConfig()): number {
  return parseDurationToMs(config.guestSessionTtl ?? "24h");
}

export function getDefaultTokenConfig(): TokenConfig {
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
    guestSessionTtl: env.GUEST_SESSION_TTL,
  };
}

export function signAccessToken(
  user: { id: string; email: string; isGuest?: boolean; guestExpiresAt?: number },
  config: TokenConfig = getDefaultTokenConfig(),
): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    type: "access",
    ...(user.isGuest ? { isGuest: true } : {}),
    ...(typeof user.guestExpiresAt === "number" ? { guestExpiresAt: user.guestExpiresAt } : {}),
  };
  const options: SignOptions = {
    expiresIn: config.accessExpiresIn as SignOptions["expiresIn"],
    algorithm: "HS256",
  };
  return jwt.sign(payload, config.accessSecret, options);
}

export function signRefreshToken(
  userId: string,
  config: TokenConfig = getDefaultTokenConfig(),
  expiresAtOverride?: Date,
): { token: string; tokenHash: string; expiresAt: Date } {
  const payload: RefreshTokenPayload = {
    sub: userId,
    jti: crypto.randomUUID(),
    type: "refresh",
  };
  const defaultExpiryMs = parseDurationToMs(config.refreshExpiresIn);
  const now = Date.now();
  const targetExpiresAt =
    expiresAtOverride && expiresAtOverride.getTime() < now + defaultExpiryMs
      ? expiresAtOverride
      : new Date(now + defaultExpiryMs);
  const ttlSeconds = Math.max(1, Math.floor((targetExpiresAt.getTime() - now) / 1000));

  const options: SignOptions = {
    expiresIn: expiresAtOverride ? ttlSeconds : (config.refreshExpiresIn as SignOptions["expiresIn"]),
    algorithm: "HS256",
  };
  const token = jwt.sign(payload, config.refreshSecret, options);
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: targetExpiresAt,
  };
}

export function verifyAccessToken(
  token: string,
  config: TokenConfig = getDefaultTokenConfig(),
): AccessTokenPayload {
  const decoded = jwt.verify(token, config.accessSecret, { algorithms: ["HS256"] });
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    decoded.type !== "access" ||
    typeof decoded.sub !== "string" ||
    typeof decoded.email !== "string"
  ) {
    throw new Error("Invalid access token payload");
  }
  return decoded as AccessTokenPayload;
}

export function verifyRefreshToken(
  token: string,
  config: TokenConfig = getDefaultTokenConfig(),
): RefreshTokenPayload {
  const decoded = jwt.verify(token, config.refreshSecret, { algorithms: ["HS256"] });
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    decoded.type !== "refresh" ||
    typeof decoded.sub !== "string" ||
    typeof decoded.jti !== "string"
  ) {
    throw new Error("Invalid refresh token payload");
  }
  return decoded as RefreshTokenPayload;
}
