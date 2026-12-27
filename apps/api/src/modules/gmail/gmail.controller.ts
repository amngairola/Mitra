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
    const result = await gmailService.listLogs(getAuthenticatedUserId(req));
    res.status(200).json({ logs: result });
  };

  const connect: RequestHandler = async (req, res) => {
    const authorizationUrl = gmailService.createConnectUrl(getAuthenticatedUserId(req));
    res.status(200).json({ authorizationUrl });
  };

  const callback: RequestHandler = async (req, res) => {
    const baseSettings = gmailService.frontendSettingsUrl;
    const errorParam = typeof req.query.error === "string" ? req.query.error : undefined;

    if (errorParam) {
      const qs = new URLSearchParams({
        gmail: "error",
        reason:
          errorParam === "access_denied"
            ? "Gmail permission request was cancelled."
            : "Google declined the Gmail authorization request.",
      });
      res.redirect(302, `${baseSettings}?${qs.toString()}`);
      return;
    }

    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    const state = typeof req.query.state === "string" ? req.query.state : undefined;

    try {
      await gmailService.handleCallback({ code, state });
      res.redirect(302, `${baseSettings}?gmail=connected`);
    } catch (error) {
      if (!(error instanceof AppError)) {
        console.error(
          "[gmail.oauth] callback error:",
          error instanceof Error ? error.message : "Unknown error",
        );
      }
      const message =
        error instanceof AppError ? error.message : "Could not complete Gmail connection.";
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
