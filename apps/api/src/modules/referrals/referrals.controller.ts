import type {
  DuplicateReferralConflictPayload,
  ListReferralsQuery,
  ReferralSuggestionsQuery,
} from "@applyflow/shared";
import type { RequestHandler } from "express";
import { AppError } from "../../utils/appError.js";
import { getAuthenticatedUserId, getValidatedIdParam } from "../../utils/requestContext.js";
import { DuplicateReferralError, type ReferralsService } from "./referrals.service.js";

function sendDuplicateConflict(
  res: Parameters<RequestHandler>[1],
  error: DuplicateReferralError,
): void {
  const payload: DuplicateReferralConflictPayload = {
    error: {
      code: "DUPLICATE_REFERRAL",
      message: error.message,
      matchReason: error.matchReason,
      existingContact: error.existingContact,
    },
  };
  res.status(409).json(payload);
}

export function createReferralsController(referralsService: ReferralsService) {
  const create: RequestHandler = async (req, res) => {
    try {
      const referral = await referralsService.create(getAuthenticatedUserId(req), req.body);
      res.status(201).json({ referral });
    } catch (error) {
      if (error instanceof DuplicateReferralError) {
        sendDuplicateConflict(res, error);
        return;
      }
      throw error;
    }
  };

  const list: RequestHandler = async (req, res) => {
    const validated = res.locals.validated as { query: ListReferralsQuery };
    const result = await referralsService.list(getAuthenticatedUserId(req), validated.query);
    res.status(200).json(result);
  };

  const suggestions: RequestHandler = async (req, res) => {
    const validated = res.locals.validated as { query: ReferralSuggestionsQuery };
    const result = await referralsService.suggestMatches(
      getAuthenticatedUserId(req),
      validated.query,
    );
    res.status(200).json(result);
  };

  const getById: RequestHandler = async (req, res) => {
    const referral = await referralsService.getById(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Referral contact"),
    );
    res.status(200).json({ referral });
  };

  const update: RequestHandler = async (req, res) => {
    try {
      const referral = await referralsService.update(
        getAuthenticatedUserId(req),
        getValidatedIdParam(res, "Referral contact"),
        req.body,
      );
      res.status(200).json({ referral });
    } catch (error) {
      if (error instanceof DuplicateReferralError) {
        sendDuplicateConflict(res, error);
        return;
      }
      throw error;
    }
  };

  const remove: RequestHandler = async (req, res) => {
    await referralsService.remove(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Referral contact"),
    );
    res.status(204).send();
  };

  const extractText: RequestHandler = async (req, res) => {
    const extracted = referralsService.extractFromText(req.body.text);
    res.status(200).json({ extracted });
  };

  const extractScreenshot: RequestHandler = async (req, res) => {
    if (!req.file) {
      throw new AppError(
        400,
        "MISSING_FILE",
        "Please attach a screenshot image using the 'screenshot' field",
      );
    }
    const extracted = await referralsService.extractFromScreenshot(req.file.buffer);
    res.status(200).json({ extracted });
  };

  return {
    create,
    list,
    suggestions,
    getById,
    update,
    remove,
    extractText,
    extractScreenshot,
  };
}
