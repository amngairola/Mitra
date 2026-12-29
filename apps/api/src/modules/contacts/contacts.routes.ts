import {
  discoverContactsSchema,
  listDiscoveredContactsQuerySchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createContactsController } from "./contacts.controller.js";
import type { ContactsService } from "./contacts.service.js";

export function createContactsRouter(
  contactsService: ContactsService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createContactsController(contactsService);

  const discoverRateLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 15,
    keyPrefix: "contacts:discover",
  });

  router.use(requireAuth);

  router.get(
    "/",
    validateRequest({ query: listDiscoveredContactsQuerySchema }),
    controller.list,
  );
  router.post(
    "/discover",
    requirePermanentUser,
    discoverRateLimit,
    validateRequest({ body: discoverContactsSchema }),
    controller.discover,
  );

  return router;
}
