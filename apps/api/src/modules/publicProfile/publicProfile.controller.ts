import type { RequestHandler } from "express";
import { verifyAccessToken, type TokenConfig } from "../../utils/authCrypto.js";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { PublicProfileService } from "./publicProfile.service.js";

function readOptionalUserId(header: string | undefined, tokenConfig: TokenConfig): string | undefined {
  if (!header || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return undefined;
  try {
    return verifyAccessToken(token, tokenConfig).sub;
  } catch {
    return undefined;
  }
}

export function createPublicProfileController(
  publicProfileService: PublicProfileService,
  tokenConfig: TokenConfig,
) {
  const getMe: RequestHandler = async (req, res) => {
    const data = await publicProfileService.getMySettings(getAuthenticatedUserId(req));
    res.status(200).json(data);
  };

  const updateMe: RequestHandler = async (req, res) => {
    const settings = await publicProfileService.upsertMySettings(
      getAuthenticatedUserId(req),
      req.body,
    );
    res.status(200).json({ settings });
  };

  const getPreview: RequestHandler = async (req, res) => {
    const preview = await publicProfileService.getOwnerPreview(getAuthenticatedUserId(req));
    res.status(200).json(preview);
  };

  const sync: RequestHandler = async (req, res) => {
    const result = await publicProfileService.syncFromCareerProfile(getAuthenticatedUserId(req));
    res.status(200).json(result);
  };

  const publish: RequestHandler = async (req, res) => {
    const settings = await publicProfileService.setPublished(getAuthenticatedUserId(req), true);
    res.status(200).json({ settings });
  };

  const unpublish: RequestHandler = async (req, res) => {
    const settings = await publicProfileService.setPublished(getAuthenticatedUserId(req), false);
    res.status(200).json({ settings });
  };

  const checkSlug: RequestHandler = async (req, res) => {
    const validatedParams = (res.locals.validated as { params?: { slug?: string } } | undefined)
      ?.params;
    const slug = validatedParams?.slug ?? String(req.params.slug ?? "");
    const currentUserId = readOptionalUserId(req.headers.authorization, tokenConfig);
    const result = await publicProfileService.checkSlug(slug, currentUserId);
    res.status(200).json(result);
  };

  const getPublic: RequestHandler = async (req, res) => {
    const validatedParams = (res.locals.validated as { params?: { slug?: string } } | undefined)
      ?.params;
    const slug = validatedParams?.slug ?? String(req.params.slug ?? "");
    const result = await publicProfileService.getPublicBySlug(slug);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(result);
  };

  return {
    getMe,
    updateMe,
    sync,
    getPreview,
    publish,
    unpublish,
    checkSlug,
    getPublic,
  };
}
