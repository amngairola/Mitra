import { Router, type RequestHandler } from "express";
import { createAuthRouter } from "../modules/auth/auth.routes.js";
import type { AuthService } from "../modules/auth/auth.service.js";
import { createComposioRouter } from "../modules/composio/composio.routes.js";
import type { ComposioService } from "../modules/composio/composio.service.js";
import { createContactsRouter } from "../modules/contacts/contacts.routes.js";
import type { ContactsService } from "../modules/contacts/contacts.service.js";
import { createDemoRouter } from "../modules/demo/demo.routes.js";
import type { DemoService } from "../modules/demo/demo.service.js";
import { createGmailRouter } from "../modules/gmail/gmail.routes.js";
import type { GmailService } from "../modules/gmail/gmail.service.js";
import { healthRouter } from "../modules/health/health.routes.js";
import { createJobsRouter } from "../modules/jobs/jobs.routes.js";
import type { JobsService } from "../modules/jobs/jobs.service.js";
import { createOutreachRouter } from "../modules/outreach/outreach.routes.js";
import type { OutreachService } from "../modules/outreach/outreach.service.js";
import { createProfileRouter } from "../modules/profile/profile.routes.js";
import type { ProfileService } from "../modules/profile/profile.service.js";
import { createPublicProfileRouter } from "../modules/publicProfile/publicProfile.routes.js";
import type { PublicProfileService } from "../modules/publicProfile/publicProfile.service.js";
import { createReferralsRouter } from "../modules/referrals/referrals.routes.js";
import type { ReferralsService } from "../modules/referrals/referrals.service.js";
import { createStrategyRouter } from "../modules/strategy/strategy.routes.js";
import type { StrategyService } from "../modules/strategy/strategy.service.js";
import type { TokenConfig } from "../utils/authCrypto.js";

export interface ApiRouterDeps {
  authService: AuthService;
  profileService: ProfileService;
  publicProfileService: PublicProfileService;
  jobsService: JobsService;
  referralsService: ReferralsService;
  contactsService: ContactsService;
  demoService: DemoService;
  gmailService: GmailService;
  composioService: ComposioService;
  outreachService: OutreachService;
  strategyService: StrategyService;
  requireAuth: RequestHandler;
  tokenConfig: TokenConfig;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.use("/health", healthRouter);
  router.use(
    "/auth",
    createAuthRouter(deps.authService, deps.requireAuth, () => deps.demoService.loginAsDemo()),
  );
  router.use("/profile", createProfileRouter(deps.profileService, deps.requireAuth));
  router.use(
    "/public-profile",
    createPublicProfileRouter(deps.publicProfileService, deps.requireAuth, deps.tokenConfig),
  );
  router.use("/jobs", createJobsRouter(deps.jobsService, deps.requireAuth));
  router.use("/referrals", createReferralsRouter(deps.referralsService, deps.requireAuth));
  router.use("/contacts", createContactsRouter(deps.contactsService, deps.requireAuth));
  router.use("/demo", createDemoRouter(deps.demoService, deps.requireAuth));
  router.use("/gmail", createGmailRouter(deps.gmailService, deps.requireAuth));
  router.use("/composio", createComposioRouter(deps.composioService, deps.requireAuth));
  router.use("/outreach", createOutreachRouter(deps.outreachService, deps.requireAuth));
  router.use("/strategy", createStrategyRouter(deps.strategyService, deps.requireAuth));

  return router;
}
