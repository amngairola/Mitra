import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";

const BCRYPT_ROUNDS = 12;

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: "access";
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: "refresh";
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_ROUNDS);
}

export async function verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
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
}

export function getDefaultTokenConfig(): TokenConfig {
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  };
}

export function signAccessToken(
  user: { id: string; email: string },
  config: TokenConfig = getDefaultTokenConfig(),
): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    type: "access",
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
): { token: string; tokenHash: string; expiresAt: Date } {
  const payload: RefreshTokenPayload = {
    sub: userId,
    jti: crypto.randomUUID(),
    type: "refresh",
  };
  const options: SignOptions = {
    expiresIn: config.refreshExpiresIn as SignOptions["expiresIn"],
    algorithm: "HS256",
  };
  const token = jwt.sign(payload, config.refreshSecret, options);
  const expiresAt = new Date(Date.now() + parseDurationToMs(config.refreshExpiresIn));
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt,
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
