import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { corsOptions } from "./config/cors.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFoundHandler } from "./middleware/notFound.js";
import { createRequireAuth } from "./middleware/requireAuth.js";
import { AuthService } from "./modules/auth/auth.service.js";
import {
  ComposioService,
  type ComposioClientAdapter,
} from "./modules/composio/composio.service.js";
import { ContactsService } from "./modules/contacts/contacts.service.js";
import { DemoService } from "./modules/demo/demo.service.js";
import {
  createDefaultGmailOAuthAdapter,
  getDefaultGmailOAuthConfig,
  GmailService,
  type GmailOAuthAdapter,
  type GmailOAuthConfig,
} from "./modules/gmail/gmail.service.js";
import { EmailGenerationService } from "./modules/ai/emailGenerationService.js";
import { JobsService } from "./modules/jobs/jobs.service.js";
import {
  OutreachService,
  type OutreachLlmRunner,
} from "./modules/outreach/outreach.service.js";
import { ProfileService } from "./modules/profile/profile.service.js";
import { PublicProfileService } from "./modules/publicProfile/publicProfile.service.js";
import { ReferralsService } from "./modules/referrals/referrals.service.js";
import type { StrategyEmailStreamer } from "./modules/ai/strategyEmailStreamer.js";
import {
  StrategyService,
  type StrategyServiceOptions,
} from "./modules/strategy/strategy.service.js";
import type {
  AuthRepository,
  ComposioConnectionRepository,
  DiscoveredContactRepository,
  GmailRepository,
  JobsRepository,
  ProfileRepository,
  PublicProfileRepository,
  ReferralsRepository,
  StrategyExecutionRepository,
} from "./repositories/contracts.js";
import {
  prismaAuthRepository,
  prismaComposioRepository,
  prismaDiscoveredContactRepository,
  prismaGmailRepository,
  prismaJobsRepository,
  prismaProfileRepository,
  prismaPublicProfileRepository,
  prismaReferralsRepository,
  prismaStrategyExecutionRepository,
} from "./repositories/prisma.repositories.js";
import { createApiRouter } from "./routes/index.js";
import { getDefaultTokenConfig, type TokenConfig } from "./utils/authCrypto.js";
import { localDiskResumeStorage, type ResumeStorage } from "./utils/fileStorage.js";
import { defaultGoogleTokenVerifier, type GoogleTokenVerifier } from "./utils/googleAuth.js";
import { defaultTesseractOcrEngine, type OcrEngine } from "./utils/ocr.js";
import { createSafePublicUrlFetcher, type PublicUrlFetcher } from "./utils/urlSafety.js";

export interface CreateAppOptions {
  authRepository?: AuthRepository;
  profileRepository?: ProfileRepository;
  publicProfileRepository?: PublicProfileRepository;
  jobsRepository?: JobsRepository;
  referralsRepository?: ReferralsRepository;
  discoveredContactRepository?: DiscoveredContactRepository;
  gmailRepository?: GmailRepository;
  composioRepository?: ComposioConnectionRepository;
  strategyRepository?: StrategyExecutionRepository;
  gmailOAuthConfig?: GmailOAuthConfig;
  gmailOAuthAdapter?: GmailOAuthAdapter;
  composioAdapter?: ComposioClientAdapter;
  composioApiKey?: string;
  composioGmailAuthConfigId?: string;
  emailGenerationService?: EmailGenerationService;
  outreachLlmRunner?: OutreachLlmRunner;
  strategyEmailStreamer?: StrategyEmailStreamer;
  strategyJdAnalyzer?: StrategyServiceOptions["jdAnalyzer"];
  googleTokenVerifier?: GoogleTokenVerifier;
  resumeStorage?: ResumeStorage;
  ocrEngine?: OcrEngine;
  urlFetcher?: PublicUrlFetcher;
  tokenConfig?: TokenConfig;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));

  const tokenConfig = options.tokenConfig ?? getDefaultTokenConfig();
  const ocrEngine = options.ocrEngine ?? defaultTesseractOcrEngine;
  const urlFetcher = options.urlFetcher ?? createSafePublicUrlFetcher();

  const authRepo = options.authRepository ?? prismaAuthRepository;
  const profileRepo = options.profileRepository ?? prismaProfileRepository;
  const publicProfileRepo = options.publicProfileRepository ?? prismaPublicProfileRepository;
  const jobsRepo = options.jobsRepository ?? prismaJobsRepository;
  const referralsRepo = options.referralsRepository ?? prismaReferralsRepository;
  const gmailRepo = options.gmailRepository ?? prismaGmailRepository;
  const composioRepo = options.composioRepository ?? prismaComposioRepository;
  const strategyRepo = options.strategyRepository ?? prismaStrategyExecutionRepository;
  const discoveredContactRepo =
    options.discoveredContactRepository ?? prismaDiscoveredContactRepository;

  const authService = new AuthService(
    authRepo,
    options.googleTokenVerifier ?? defaultGoogleTokenVerifier,
    tokenConfig,
  );
  const profileService = new ProfileService(
    profileRepo,
    options.resumeStorage ?? localDiskResumeStorage,
  );
  const publicProfileService = new PublicProfileService(publicProfileRepo, profileRepo);
  const jobsService = new JobsService(jobsRepo, ocrEngine, urlFetcher, gmailRepo);
  const referralsService = new ReferralsService(referralsRepo, ocrEngine);
  const contactsService = new ContactsService(discoveredContactRepo, jobsRepo, urlFetcher);
  const demoService = new DemoService(
    authRepo,
    authService,
    profileRepo,
    jobsRepo,
    referralsRepo,
    gmailRepo,
    publicProfileRepo,
  );
  const outreachService = new OutreachService(
    profileRepo,
    referralsRepo,
    jobsRepo,
    options.emailGenerationService ?? options.outreachLlmRunner,
    gmailRepo,
  );
  const strategyService = new StrategyService(
    strategyRepo,
    jobsRepo,
    profileRepo,
    referralsRepo,
    {
      emailStreamer: options.strategyEmailStreamer,
      jdAnalyzer: options.strategyJdAnalyzer,
    },
  );
  const gmailConfig = options.gmailOAuthConfig ?? getDefaultGmailOAuthConfig();
  const gmailService = new GmailService(
    gmailRepo,
    gmailConfig,
    options.gmailOAuthAdapter ?? createDefaultGmailOAuthAdapter(gmailConfig),
    authRepo,
    jobsRepo,
  );
  const composioService = new ComposioService(authRepo, {
    apiKey: options.composioApiKey,
    gmailAuthConfigId: options.composioGmailAuthConfigId,
    stateSecret: tokenConfig.accessSecret,
    adapter: options.composioAdapter,
    composioRepo,
    gmailRepo,
    jobsRepo,
  });
  const requireAuth = createRequireAuth(tokenConfig);

  app.use(
    "/api",
    createApiRouter({
      authService,
      profileService,
      publicProfileService,
      jobsService,
      referralsService,
      contactsService,
      demoService,
      gmailService,
      composioService,
      outreachService,
      strategyService,
      requireAuth,
      tokenConfig,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
