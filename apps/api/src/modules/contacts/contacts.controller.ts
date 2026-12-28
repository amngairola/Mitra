import type { RequestHandler } from "express";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { ContactsService } from "./contacts.service.js";

export function createContactsController(contactsService: ContactsService) {
  const list: RequestHandler = async (req, res) => {
    const query = (res.locals.validated as { query?: { company?: string; jobId?: string } } | undefined)
      ?.query;
    const contacts = await contactsService.list(getAuthenticatedUserId(req), {
      company: query?.company,
      jobId: query?.jobId,
    });
    res.status(200).json({ contacts });
  };

  const discover: RequestHandler = async (req, res) => {
    const result = await contactsService.discover(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  return { list, discover };
}
