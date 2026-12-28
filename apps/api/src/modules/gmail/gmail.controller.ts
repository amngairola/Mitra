import type { RequestHandler } from "express";
import { AppError } from "../../utils/appError.js";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { GmailService } from "./gmail.service.js";

export function createGmailController(gmailService: GmailService) {
  const status: RequestHandler = async (req, res) => {
    const result = await gmailService.getStatus(getAuthenticatedUserId(req));
    res.status(200).json(result);
  };

  const logs: RequestHandler = async (req, res) => {
    const jobId = typeof req.query.jobId === "string" && req.query.jobId.trim() ? req.query.jobId.trim() : undefined;
    const result = await gmailService.listLogs(getAuthenticatedUserId(req), 50, jobId);
    res.status(200).json({ logs: result });
  };

  const connect: RequestHandler = async (req, res) => {
    const authorizationUrl = await gmailService.createConnectUrl(getAuthenticatedUserId(req));
    res.status(200).json({ authorizationUrl });
  };

  const callback: RequestHandler = async (req, res) => {
    const baseSettings = gmailService.frontendSettingsUrl;
    const errorParam = typeof req.query.error === "string" ? req.query.error : undefined;

    if (errorParam) {
      const safeReason =
        errorParam === "access_denied"
          ? "Gmail permission request was cancelled."
          : "Unable to connect Gmail. Please try again.";
      console.info(
        `[gmail.oauth] callback_status=error reason=${errorParam === "access_denied" ? "access_denied" : "provider_error"}`,
      );
      const qs = new URLSearchParams({
        gmail: "error",
        reason: safeReason,
      });
      res.redirect(302, `${baseSettings}?${qs.toString()}`);
      return;
    }

    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    const state = typeof req.query.state === "string" ? req.query.state : undefined;

    try {
      await gmailService.handleCallback({ code, state });
      console.info("[gmail.oauth] callback_status=success");
      res.redirect(302, `${baseSettings}?gmail=connected`);
    } catch (error) {
      console.info(
        `[gmail.oauth] callback_status=error reason=${error instanceof AppError ? error.code : "callback_failed"}`,
      );
      const message =
        error instanceof AppError ? error.message : "Unable to connect Gmail. Please try again.";
      const qs = new URLSearchParams({ gmail: "error", reason: message });
      res.redirect(302, `${baseSettings}?${qs.toString()}`);
    }
  };

  const createDraft: RequestHandler = async (req, res) => {
    const result = await gmailService.createDraft(getAuthenticatedUserId(req), req.body);
    res.status(201).json(result);
  };

  const send: RequestHandler = async (req, res) => {
    const result = await gmailService.sendEmail(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const disconnect: RequestHandler = async (req, res) => {
    await gmailService.disconnect(getAuthenticatedUserId(req));
    res.status(204).send();
  };

  return { status, logs, connect, callback, createDraft, send, disconnect };
}
