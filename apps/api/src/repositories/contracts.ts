import type {
  AuthProvider,
  ContactVerificationStatus,
  DuplicateMatchReason,
  JobSourceType,
  JobStatus,
  PlanTier,
  PortfolioAccentColor,
  PortfolioFontFamily,
  PortfolioOverridableField,
  PortfolioTemplateId,
  PortfolioTheme,
  ProfessionalLinkCategory,
  ProfileMediaType,
  ReferralSourceType,
  StrategyExecutionSnapshot,
  StrategyExecutionStatus,
  StrategyStepName,
} from "@applyflow/shared";

export interface UserEntity {
  id: string;
  name: string;
  email: string;
  passwordHash: string | null;
  authProvider: AuthProvider;
  googleId: string | null;
  isDemo?: boolean;
  planTier?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshTokenEntity {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenHash: string | null;
  createdAt: Date;
}

export interface UserProfileEntity {
  id: string;
  userId: string;
  summary: string;
  preferredRoles: string[];
  location: string | null;
  availability: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillEntity {
  id: string;
  userId: string;
  name: string;
}

export interface EducationEntity {
  id: string;
  userId: string;
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: Date | null;
  endDate: Date | null;
  description: string | null;
}

export interface ProjectEntity {
  id: string;
  userId: string;
  name: string;
  description: string;
  technologies: string[];
  projectUrl: string | null;
  githubUrl: string | null;
}

export interface ExperienceEntity {
  id: string;
  userId: string;
  company: string;
  designation: string;
  description: string;
  startDate: Date | null;
  endDate: Date | null;
}

export interface ResumeEntity {
  id: string;
  userId: string;
  fileUrl: string;
  extractedText: string;
  uploadedAt: Date;
}

export interface ProfileMediaEntity {
  id: string;
  userId: string;
  type: ProfileMediaType;
  title: string;
  mediaUrl: string;
}

export interface ProfessionalLinkEntity {
  id: string;
  userId: string;
  label: string;
  url: string;
  description: string | null;
  category: ProfessionalLinkCategory;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobEntity {
  id: string;
  userId: string;
  company: string;
  role: string;
  description: string;
  location: string | null;
  employmentType: string | null;
  experienceLevel: string | null;
  salaryRange: string | null;
  jobUrl: string | null;
  sourceType: JobSourceType;
  status: JobStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReferralContactEntity {
  id: string;
  userId: string;
  name: string;
  company: string;
  designation: string | null;
  email: string | null;
  linkedinUrl: string | null;
  notes: string | null;
  sourceType: ReferralSourceType;
  createdAt: Date;
  updatedAt: Date;
}

export interface GmailConnectionEntity {
  id: string;
  userId: string;
  gmailEmail: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string | null;
  scope: string;
  tokenExpiresAt: Date | null;
  connectedAt: Date;
  updatedAt: Date;
}

export interface GmailMessageLogEntity {
  id: string;
  userId: string;
  jobId?: string | null;
  action: "DRAFT" | "SENT";
  idempotencyKey: string | null;
  gmailDraftId: string | null;
  gmailMessageId: string | null;
  recipientEmail: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  createdAt: Date;
}

export type ComposioConnectionStatusValue =
  | "INITIATED"
  | "INITIALIZING"
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "INACTIVE"
  | "FAILED"
  | "DISCONNECTED";

export interface ComposioConnectionEntity {
  id: string;
  userId: string;
  toolkit: string;
  authConfigId: string;
  sessionId: string | null;
  connectedAccountId: string | null;
  status: ComposioConnectionStatusValue;
  connectedEmail: string | null;
  lastError: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ComposioConnectionRepository {
  findByUserAndToolkit(userId: string, toolkit: string): Promise<ComposioConnectionEntity | null>;
  findByConnectedAccountId(connectedAccountId: string): Promise<ComposioConnectionEntity | null>;
  upsert(
    userId: string,
    toolkit: string,
    data: {
      authConfigId: string;
      sessionId?: string | null;
      connectedAccountId?: string | null;
      status: ComposioConnectionStatusValue;
      connectedEmail?: string | null;
      lastError?: string | null;
      verifiedAt?: Date | null;
    },
  ): Promise<ComposioConnectionEntity>;
  deleteByUserAndToolkit(userId: string, toolkit: string): Promise<boolean>;
}

export interface DiscoveredContactEntity {
  id: string;
  userId: string;
  jobId: string | null;
  company: string;
  domain: string;
  name: string | null;
  designation: string;
  email: string;
  sourceUrl: string;
  verificationStatus: ContactVerificationStatus;
  confidenceScore: number;
  discoveredAt: Date;
}

export interface DiscoveredContactRepository {
  listByUser(
    userId: string,
    filter?: { company?: string; jobId?: string },
  ): Promise<DiscoveredContactEntity[]>;
  upsertMany(
    userId: string,
    items: Array<Omit<DiscoveredContactEntity, "id" | "userId" | "discoveredAt">>,
  ): Promise<DiscoveredContactEntity[]>;
}

export type RefreshRotationResult =
  | { status: "rotated" }
  | { status: "not_found" }
  | { status: "reused"; userId: string }
  | { status: "expired"; userId: string };

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserEntity | null>;
  findUserById(id: string): Promise<UserEntity | null>;
  findUserByGoogleId(googleId: string): Promise<UserEntity | null>;
  findUserByGoogleIdOrEmail?(googleId: string, email: string): Promise<UserEntity | null>;
  createUser(input: {
    name: string;
    email: string;
    passwordHash: string | null;
    authProvider: AuthProvider;
    googleId?: string | null;
    isDemo?: boolean;
    planTier?: PlanTier;
  }): Promise<UserEntity>;
  linkGoogleAccount?(userId: string, googleId: string): Promise<UserEntity>;
  cleanupExpiredGuests?(cutoffDate: Date): Promise<number>;
  storeRefreshToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshTokenEntity>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenEntity | null>;
  rotateRefreshToken(input: {
    currentTokenHash: string;
    expectedUserId: string;
    nextTokenHash: string;
    nextExpiresAt: Date;
  }): Promise<RefreshRotationResult>;
  revokeRefreshToken(tokenHash: string, replacedByTokenHash?: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string): Promise<void>;
}

export interface ProfileRepository {
  getFullProfile(userId: string): Promise<{
    user: UserEntity;
    profile: UserProfileEntity | null;
    skills: SkillEntity[];
    education: EducationEntity[];
    projects: ProjectEntity[];
    experience: ExperienceEntity[];
    resume: ResumeEntity | null;
    media: ProfileMediaEntity[];
    links: ProfessionalLinkEntity[];
  } | null>;
  upsertProfile(
    userId: string,
    summary: string,
    name?: string,
    preferences?: {
      preferredRoles?: string[];
      location?: string | null;
      availability?: string | null;
    },
  ): Promise<{
    user: UserEntity;
    profile: UserProfileEntity;
  }>;

  listSkills(userId: string): Promise<SkillEntity[]>;
  createSkill(userId: string, name: string): Promise<SkillEntity>;
  updateSkill(userId: string, id: string, name: string): Promise<SkillEntity | null>;
  deleteSkill(userId: string, id: string): Promise<boolean>;

  listEducation(userId: string): Promise<EducationEntity[]>;
  createEducation(
    userId: string,
    data: Omit<EducationEntity, "id" | "userId">,
  ): Promise<EducationEntity>;
  updateEducation(
    userId: string,
    id: string,
    data: Partial<Omit<EducationEntity, "id" | "userId">>,
  ): Promise<EducationEntity | null>;
  deleteEducation(userId: string, id: string): Promise<boolean>;

  listProjects(userId: string): Promise<ProjectEntity[]>;
  createProject(
    userId: string,
    data: Omit<ProjectEntity, "id" | "userId">,
  ): Promise<ProjectEntity>;
  updateProject(
    userId: string,
    id: string,
    data: Partial<Omit<ProjectEntity, "id" | "userId">>,
  ): Promise<ProjectEntity | null>;
  deleteProject(userId: string, id: string): Promise<boolean>;

  listExperience(userId: string): Promise<ExperienceEntity[]>;
  createExperience(
    userId: string,
    data: Omit<ExperienceEntity, "id" | "userId">,
  ): Promise<ExperienceEntity>;
  updateExperience(
    userId: string,
    id: string,
    data: Partial<Omit<ExperienceEntity, "id" | "userId">>,
  ): Promise<ExperienceEntity | null>;
  deleteExperience(userId: string, id: string): Promise<boolean>;

  getLatestResume(userId: string): Promise<ResumeEntity | null>;
  listResumes?(userId: string): Promise<ResumeEntity[]>;
  saveResume(userId: string, input: { fileUrl: string; extractedText: string }): Promise<ResumeEntity>;
  deleteResume?(userId: string, id: string): Promise<boolean>;

  listMedia(userId: string): Promise<ProfileMediaEntity[]>;
  createMedia(
    userId: string,
    input: { type: ProfileMediaType; title: string; mediaUrl: string },
  ): Promise<ProfileMediaEntity>;
  deleteMedia(userId: string, id: string): Promise<boolean>;

  listLinks(userId: string): Promise<ProfessionalLinkEntity[]>;
  createLink(
    userId: string,
    input: {
      label: string;
      url: string;
      description: string | null;
      category: ProfessionalLinkCategory;
      isActive: boolean;
      sortOrder?: number;
    },
  ): Promise<ProfessionalLinkEntity>;
  updateLink(
    userId: string,
    id: string,
    data: Partial<{
      label: string;
      url: string;
      description: string | null;
      category: ProfessionalLinkCategory;
      isActive: boolean;
      sortOrder: number;
    }>,
  ): Promise<ProfessionalLinkEntity | null>;
  reorderLinks(userId: string, orderedIds: string[]): Promise<ProfessionalLinkEntity[]>;
  deleteLink(userId: string, id: string): Promise<boolean>;
}

export interface JobsRepository {
  create(
    userId: string,
    data: Omit<JobEntity, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<JobEntity>;
  list(
    userId: string,
    params: {
      page: number;
      limit: number;
      search?: string;
      status?: JobStatus;
      sort: "newest" | "oldest";
    },
  ): Promise<{
    jobs: JobEntity[];
    total: number;
    statusCounts: Record<JobStatus, number>;
  }>;
  findById(userId: string, id: string): Promise<JobEntity | null>;
  update(
    userId: string,
    id: string,
    data: Partial<Omit<JobEntity, "id" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<JobEntity | null>;
  delete(userId: string, id: string): Promise<boolean>;
}

export interface DuplicateCheckResult {
  matchReason: DuplicateMatchReason;
  existingContact: ReferralContactEntity;
}

export interface ReferralsRepository {
  create(
    userId: string,
    data: Omit<ReferralContactEntity, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<ReferralContactEntity>;
  list(
    userId: string,
    params: {
      page: number;
      limit: number;
      search?: string;
      company?: string;
    },
  ): Promise<{
    referrals: ReferralContactEntity[];
    companies: string[];
    total: number;
  }>;
  findById(userId: string, id: string): Promise<ReferralContactEntity | null>;
  findAllForDuplicateCheck(userId: string): Promise<ReferralContactEntity[]>;
  update(
    userId: string,
    id: string,
    data: Partial<Omit<ReferralContactEntity, "id" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<ReferralContactEntity | null>;
  delete(userId: string, id: string): Promise<boolean>;
}

export interface GmailRepository {
  findByUserId(userId: string): Promise<GmailConnectionEntity | null>;
  upsert(
    userId: string,
    data: {
      gmailEmail: string;
      accessTokenEncrypted: string;
      refreshTokenEncrypted: string | null;
      scope: string;
      tokenExpiresAt: Date | null;
    },
  ): Promise<GmailConnectionEntity>;
  deleteByUserId(userId: string): Promise<boolean>;
  findLogByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<GmailMessageLogEntity | null>;
  listLogs?(userId: string, limit?: number, jobId?: string): Promise<GmailMessageLogEntity[]>;
  createLog(data: {
    userId: string;
    jobId?: string | null;
    action: "DRAFT" | "SENT";
    idempotencyKey?: string | null;
    gmailDraftId?: string | null;
    gmailMessageId?: string | null;
    recipientEmail: string;
    cc?: string[];
    bcc?: string[];
    subject: string;
  }): Promise<GmailMessageLogEntity>;
}

export interface PublicProfileEntity {
  id: string;
  userId: string;
  slug: string;
  isPublished: boolean;
  allowIndexing: boolean;
  templateId?: PortfolioTemplateId | string;
  theme?: PortfolioTheme | string;
  accentColor?: PortfolioAccentColor | string;
  fontFamily?: PortfolioFontFamily | string;
  displayName?: string | null;
  headline: string | null;
  about: string | null;
  locationOverride?: string | null;
  availabilityOverride?: string | null;
  profileImage: string | null;
  contactEmail: string | null;
  showContactEmail: boolean;
  publicPhone?: string | null;
  showPhone?: boolean;
  showAvailability: boolean;
  visibleSections: unknown;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
  certifications?: unknown;
  achievements?: unknown;
  careerSnapshot?: unknown;
  overriddenFields?: string[];
  lastSyncedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicProfileSlugRedirectEntity {
  id: string;
  oldSlug: string;
  publicProfileId: string;
  createdAt: Date;
}

export interface UpsertPublicProfileData {
  slug: string;
  allowIndexing: boolean;
  templateId: PortfolioTemplateId;
  theme: PortfolioTheme;
  accentColor: PortfolioAccentColor;
  fontFamily: PortfolioFontFamily;
  displayName: string | null;
  headline: string | null;
  about: string | null;
  locationOverride: string | null;
  availabilityOverride: string | null;
  profileImage: string | null;
  contactEmail: string | null;
  showContactEmail: boolean;
  publicPhone: string | null;
  showPhone: boolean;
  showAvailability: boolean;
  visibleSections: Record<string, boolean>;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
  certifications: unknown;
  achievements: unknown;
  careerSnapshot: unknown;
  overriddenFields: PortfolioOverridableField[];
  lastSyncedAt: Date | null;
}

export interface PublicProfileRepository {
  findByUserId(userId: string): Promise<PublicProfileEntity | null>;
  findBySlug(slug: string): Promise<PublicProfileEntity | null>;
  findRedirectByOldSlug(oldSlug: string): Promise<{
    redirect: PublicProfileSlugRedirectEntity;
    target: PublicProfileEntity;
  } | null>;
  upsert(
    userId: string,
    data: UpsertPublicProfileData,
    previousSlugToRedirect?: string | null,
  ): Promise<PublicProfileEntity>;
  setPublished(userId: string, isPublished: boolean): Promise<PublicProfileEntity | null>;
}

export interface StrategyExecutionEntity {
  id: string;
  userId: string;
  jobId: string;
  threadId: string;
  company: string;
  role: string;
  status: StrategyExecutionStatus;
  currentStep: StrategyStepName | null;
  snapshot: StrategyExecutionSnapshot;
  errorMessage: string | null;
  totalDurationMs: number | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StrategyExecutionRepository {
  create(input: {
    id?: string;
    userId: string;
    jobId: string;
    threadId: string;
    company: string;
    role: string;
    status: StrategyExecutionStatus;
    currentStep: StrategyStepName | null;
    snapshot: StrategyExecutionSnapshot;
  }): Promise<StrategyExecutionEntity>;
  findByIdAndUser(id: string, userId: string): Promise<StrategyExecutionEntity | null>;
  findActiveByUserAndJob(userId: string, jobId: string): Promise<StrategyExecutionEntity | null>;
  findLatestByUserAndJob(userId: string, jobId: string): Promise<StrategyExecutionEntity | null>;
  listByUser(userId: string, limit?: number, jobId?: string): Promise<StrategyExecutionEntity[]>;
  update(
    id: string,
    userId: string,
    data: Partial<{
      status: StrategyExecutionStatus;
      currentStep: StrategyStepName | null;
      snapshot: StrategyExecutionSnapshot;
      errorMessage: string | null;
      totalDurationMs: number | null;
      completedAt: Date | null;
    }>,
  ): Promise<StrategyExecutionEntity | null>;
}
