import type { CookieOptions, RequestHandler, Response } from "express";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/appError.js";
import { sanitizeGoogleAvatarUrl } from "../../utils/googleAuth.js";
import type { AuthService } from "./auth.service.js";

const AVATAR_COOKIE_NAME = "applyflow_avatar_url";

function getRefreshCookieOptions(expiresAt?: Date): CookieOptions {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.COOKIE_SAME_SITE,
    path: "/api/auth",
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(env.REFRESH_COOKIE_NAME, token, getRefreshCookieOptions(expiresAt));
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(env.REFRESH_COOKIE_NAME, { ...getRefreshCookieOptions(), maxAge: 0 });
}

function clearAvatarCookie(res: Response): void {
  res.clearCookie(AVATAR_COOKIE_NAME, { ...getRefreshCookieOptions(), maxAge: 0 });
}

function setAvatarCookie(res: Response, avatarUrl: string | null | undefined, expiresAt: Date): void {
  const safeUrl = sanitizeGoogleAvatarUrl(avatarUrl);
  if (safeUrl) {
    res.cookie(AVATAR_COOKIE_NAME, safeUrl, getRefreshCookieOptions(expiresAt));
  } else {
    clearAvatarCookie(res);
  }
}

function readAvatarCookie(req: Parameters<RequestHandler>[0]): string | null {
  return sanitizeGoogleAvatarUrl(req.cookies?.[AVATAR_COOKIE_NAME]);
}

function readRefreshTokenFromRequest(req: Parameters<RequestHandler>[0]): string | undefined {
  const fromCookie = req.cookies?.[env.REFRESH_COOKIE_NAME];
  if (typeof fromCookie === "string" && fromCookie.trim()) {
    return fromCookie.trim();
  }
  const fromBody = req.body?.refreshToken;
  if (typeof fromBody === "string" && fromBody.trim()) {
    return fromBody.trim();
  }
  return undefined;
}

export function createAuthController(
  authService: AuthService,
  createGuestSession?: () => Promise<{
    response: unknown;
    refreshToken: string;
    refreshExpiresAt: Date;
  }>,
) {
  const googleSignIn: RequestHandler = async (req, res) => {
    const result = await authService.authenticateWithGoogle(req.body.idToken);
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    setAvatarCookie(res, result.response.user.avatarUrl, result.refreshExpiresAt);
    res.status(200).json(result.response);
  };

  const guestSignIn: RequestHandler = async (_req, res) => {
    if (!createGuestSession) {
      throw new AppError(503, "GUEST_UNAVAILABLE", "Guest mode is currently unavailable.");
    }
    const result = await createGuestSession();
    clearAvatarCookie(res);
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    res.status(200).json(result.response);
  };

  const refresh: RequestHandler = async (req, res) => {
    const rawToken = readRefreshTokenFromRequest(req);
    if (!rawToken) {
      console.info("[auth.refresh] cookie_present=false status=401 reason=MISSING_REFRESH_TOKEN");
      clearRefreshCookie(res);
      clearAvatarCookie(res);
      throw new AppError(401, "MISSING_REFRESH_TOKEN", "Refresh token is required");
    }
    const avatarUrl = readAvatarCookie(req);
    try {
      const result = await authService.refresh(rawToken, avatarUrl);
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
      if (avatarUrl) {
        setAvatarCookie(res, avatarUrl, result.refreshExpiresAt);
      }
      console.info("[auth.refresh] cookie_present=true status=200 rotated=true");
      res.status(200).json(result.response);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 401) {
        console.info(`[auth.refresh] cookie_present=true status=401 reason=${error.code}`);
        clearRefreshCookie(res);
        clearAvatarCookie(res);
      } else {
        console.info("[auth.refresh] cookie_present=true status=500 reason=UNEXPECTED_ERROR");
      }
      throw error;
    }
  };

  const logout: RequestHandler = async (req, res) => {
    const rawToken = readRefreshTokenFromRequest(req);
    await authService.logout(rawToken);
    clearRefreshCookie(res);
    clearAvatarCookie(res);
    res.status(200).json({ message: "Logged out successfully" });
  };

  const me: RequestHandler = async (req, res) => {
    if (!req.authUser) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    const user = await authService.getCurrentUser(req.authUser.id, readAvatarCookie(req));
    res.status(200).json({ user });
  };

  return { googleSignIn, guestSignIn, refresh, logout, me };
}
