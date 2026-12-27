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
  createDefaultGmailOAuthAdapter,
  getDefaultGmailOAuthConfig,
  GmailService,
  type GmailOAuthAdapter,
  type GmailOAuthConfig,
} from "./modules/gmail/gmail.service.js";
import { JobsService } from "./modules/jobs/jobs.service.js";
import {
  createDefaultGeminiOutreachRunner,
  OutreachService,
  type OutreachLlmRunner,
} from "./modules/outreach/outreach.service.js";
import { ProfileService } from "./modules/profile/profile.service.js";
import { PublicProfileService } from "./modules/publicProfile/publicProfile.service.js";
import { ReferralsService } from "./modules/referrals/referrals.service.js";
import type {
  AuthRepository,
  GmailRepository,
  JobsRepository,
  ProfileRepository,
  PublicProfileRepository,
  ReferralsRepository,
} from "./repositories/contracts.js";
import {
  prismaAuthRepository,
  prismaGmailRepository,
  prismaJobsRepository,
  prismaProfileRepository,
  prismaPublicProfileRepository,
  prismaReferralsRepository,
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
  gmailRepository?: GmailRepository;
  gmailOAuthConfig?: GmailOAuthConfig;
  gmailOAuthAdapter?: GmailOAuthAdapter;
  outreachLlmRunner?: OutreachLlmRunner;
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

  const profileRepo = options.profileRepository ?? prismaProfileRepository;
  const jobsRepo = options.jobsRepository ?? prismaJobsRepository;
  const referralsRepo = options.referralsRepository ?? prismaReferralsRepository;

  const authService = new AuthService(
    options.authRepository ?? prismaAuthRepository,
    options.googleTokenVerifier ?? defaultGoogleTokenVerifier,
    tokenConfig,
  );
  const profileService = new ProfileService(
    profileRepo,
    options.resumeStorage ?? localDiskResumeStorage,
  );
  const publicProfileService = new PublicProfileService(
    options.publicProfileRepository ?? prismaPublicProfileRepository,
    profileRepo,
  );
  const jobsService = new JobsService(jobsRepo, ocrEngine, urlFetcher);
  const referralsService = new ReferralsService(referralsRepo, ocrEngine);
  const outreachService = new OutreachService(
    profileRepo,
    referralsRepo,
    jobsRepo,
    options.outreachLlmRunner ?? createDefaultGeminiOutreachRunner(),
  );
  const gmailConfig = options.gmailOAuthConfig ?? getDefaultGmailOAuthConfig();
  const gmailService = new GmailService(
    options.gmailRepository ?? prismaGmailRepository,
    gmailConfig,
    options.gmailOAuthAdapter ?? createDefaultGmailOAuthAdapter(gmailConfig),
  );
  const requireAuth = createRequireAuth(tokenConfig);

  app.use(
    "/api",
    createApiRouter({
      authService,
      profileService,
      publicProfileService,
      jobsService,
      referralsService,
      gmailService,
      outreachService,
      requireAuth,
      tokenConfig,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
