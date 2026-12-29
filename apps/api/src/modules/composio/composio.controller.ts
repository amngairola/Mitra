import type { RequestHandler } from "express";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { ComposioService } from "./composio.service.js";

export function createComposioController(composioService: ComposioService) {
  const status: RequestHandler = async (req, res) => {
    const rawToolkits =
      typeof req.query.toolkits === "string"
        ? req.query.toolkits
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        : undefined;
    const result = await composioService.getStatus(getAuthenticatedUserId(req), rawToolkits);
    res.status(200).json(result);
  };

  const connect: RequestHandler = async (req, res) => {
    const result = await composioService.connectToolkit(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const searchTools: RequestHandler = async (req, res) => {
    const result = await composioService.searchTools(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const executeTool: RequestHandler = async (req, res) => {
    const result = await composioService.executeTool(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const gmailStatus: RequestHandler = async (req, res) => {
    const result = await composioService.getGmailStatus(getAuthenticatedUserId(req));
    res.status(200).json(result);
  };

  const gmailConnect: RequestHandler = async (req, res) => {
    const result = await composioService.connectGmail(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const gmailVerify: RequestHandler = async (req, res) => {
    const result = await composioService.verifyGmailConnection(
      getAuthenticatedUserId(req),
      req.body,
    );
    res.status(200).json(result);
  };

  const gmailCallback: RequestHandler = async (req, res) => {
    const state = typeof req.query.state === "string" ? req.query.state : undefined;
    const connectedAccountId =
      typeof req.query.connected_account_id === "string"
        ? req.query.connected_account_id
        : undefined;
    const statusParam = typeof req.query.status === "string" ? req.query.status : undefined;
    const errorParam = typeof req.query.error === "string" ? req.query.error : undefined;

    const { redirectUrl } = await composioService.handleGmailCallback({
      state,
      connectedAccountId,
      status: statusParam,
      error: errorParam,
    });
    res.redirect(302, redirectUrl);
  };

  const gmailDisconnect: RequestHandler = async (req, res) => {
    await composioService.disconnectGmail(getAuthenticatedUserId(req));
    res.status(204).send();
  };

  const gmailCreateDraft: RequestHandler = async (req, res) => {
    const result = await composioService.createGmailDraft(getAuthenticatedUserId(req), req.body);
    res.status(201).json(result);
  };

  const gmailGetDraft: RequestHandler = async (req, res) => {
    const draftId = String(req.params.draftId ?? "");
    const result = await composioService.getGmailDraft(getAuthenticatedUserId(req), draftId);
    res.status(200).json(result);
  };

  const gmailSendDraft: RequestHandler = async (req, res) => {
    const draftId = String(req.params.draftId ?? "");
    const result = await composioService.sendGmailDraft(
      getAuthenticatedUserId(req),
      draftId,
      req.body,
    );
    res.status(200).json(result);
  };

  const gmailSendEmail: RequestHandler = async (req, res) => {
    const result = await composioService.sendGmailEmail(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  return {
    status,
    connect,
    searchTools,
    executeTool,
    gmailStatus,
    gmailConnect,
    gmailVerify,
    gmailCallback,
    gmailDisconnect,
    gmailCreateDraft,
    gmailGetDraft,
    gmailSendDraft,
    gmailSendEmail,
  };
}
