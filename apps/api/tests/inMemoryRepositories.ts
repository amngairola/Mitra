import { JOB_STATUS_VALUES, type JobStatus } from "@applyflow/shared";
import crypto from "node:crypto";
import { AppError } from "../src/utils/appError.js";
import { signAccessToken, type TokenConfig } from "../src/utils/authCrypto.js";
import type { GoogleTokenVerifier, VerifiedGoogleIdentity } from "../src/utils/googleAuth.js";
import type {
  AuthRepository,
  ComposioConnectionEntity,
  ComposioConnectionRepository,
  DiscoveredContactEntity,
  DiscoveredContactRepository,
  EducationEntity,
  ExperienceEntity,
  GmailConnectionEntity,
  GmailMessageLogEntity,
  GmailRepository,
  JobEntity,
  JobsRepository,
  ProfileMediaEntity,
  ProfessionalLinkEntity,
  ProfileRepository,
  ProjectEntity,
  PublicProfileEntity,
  PublicProfileRepository,
  PublicProfileSlugRedirectEntity,
  ReferralContactEntity,
  ReferralsRepository,
  RefreshTokenEntity,
  ResumeEntity,
  SkillEntity,
  StrategyExecutionEntity,
  StrategyExecutionRepository,
  UserEntity,
  UserProfileEntity,
} from "../src/repositories/contracts.js";

export function makeTestGoogleIdToken(email: string, name = "Test User", googleId?: string): string {
  const normalized = email.trim().toLowerCase();
  const sub = googleId ?? `google-sub-${normalized}`;
  return `test-google|${sub}|${normalized}|${name}`;
}

export async function createTestUserAuth(
  stores: ReturnType<typeof createInMemoryStores>,
  tokenConfig: TokenConfig,
  email: string,
  name = "Test User",
) {
  const normalized = email.trim().toLowerCase();
  const user = await stores.authRepository.createUser({
    name,
    email: normalized,
    passwordHash: null,
    authProvider: "GOOGLE",
    googleId: `google-sub-${normalized}`,
  });
  const accessToken = signAccessToken({ id: user.id, email: user.email }, tokenConfig);
  return {
    userId: user.id,
    user,
    accessToken,
    auth: { Authorization: `Bearer ${accessToken}` },
  };
}

export function createTestGoogleVerifier(
  overrides: Record<string, VerifiedGoogleIdentity> = {},
): GoogleTokenVerifier {
  return async (idToken: string) => {
    if (overrides[idToken]) {
      return overrides[idToken]!;
    }
    if (idToken.startsWith("test-google|")) {
      const [, googleId, email, name] = idToken.split("|");
      if (googleId && email) {
        return {
          googleId,
          email: email.toLowerCase(),
          name: name || "Test User",
          emailVerified: true,
        };
      }
    }
    throw new AppError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  };
}

function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function createInMemoryStores() {
  const users: UserEntity[] = [];
  const refreshTokens: RefreshTokenEntity[] = [];
  const profiles: UserProfileEntity[] = [];
  const skills: SkillEntity[] = [];
  const educations: EducationEntity[] = [];
  const projects: ProjectEntity[] = [];
  const experiences: ExperienceEntity[] = [];
  const resumes: ResumeEntity[] = [];
  const media: ProfileMediaEntity[] = [];
  const links: ProfessionalLinkEntity[] = [];
  const jobs: JobEntity[] = [];
  const referralContacts: ReferralContactEntity[] = [];
  const gmailConnections: GmailConnectionEntity[] = [];
  const composioConnections: ComposioConnectionEntity[] = [];
  const gmailLogs: GmailMessageLogEntity[] = [];
  const discoveredContacts: DiscoveredContactEntity[] = [];
  const publicProfiles: PublicProfileEntity[] = [];
  const publicProfileRedirects: PublicProfileSlugRedirectEntity[] = [];
  const strategyExecutions: StrategyExecutionEntity[] = [];

  const authRepository: AuthRepository = {
    async findUserByEmail(email) {
      return users.find((u) => u.email === email.toLowerCase()) ?? null;
    },
    async findUserById(userId) {
      return users.find((u) => u.id === userId) ?? null;
    },
    async findUserByGoogleId(googleId) {
      return users.find((u) => u.googleId === googleId) ?? null;
    },
    async findUserByGoogleIdOrEmail(googleId, email) {
      const normalized = email.toLowerCase();
      return users.find((u) => u.googleId === googleId) ?? users.find((u) => u.email === normalized) ?? null;
    },
    async createUser(input) {
      if (users.some((u) => u.email === input.email.toLowerCase())) {
        throw new AppError(409, "CONFLICT", "An account with this email already exists");
      }
      const now = new Date();
      const user: UserEntity = {
        id: id("usr"),
        name: input.name,
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
        authProvider: input.authProvider,
        googleId: input.googleId ?? null,
        isDemo: input.isDemo ?? false,
        planTier: input.planTier ?? "FREE",
        createdAt: now,
        updatedAt: now,
      };
      users.push(user);
      profiles.push({
        id: id("prf"),
        userId: user.id,
        summary: "",
        preferredRoles: [],
        location: null,
        availability: null,
        createdAt: now,
        updatedAt: now,
      });
      return user;
    },
    async storeRefreshToken(input) {
      const record: RefreshTokenEntity = {
        id: id("rft"),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
        createdAt: new Date(),
      };
      refreshTokens.push(record);
      return record;
    },
    async findRefreshTokenByHash(tokenHash) {
      return refreshTokens.find((t) => t.tokenHash === tokenHash) ?? null;
    },
    async rotateRefreshToken(input) {
      const record = refreshTokens.find((t) => t.tokenHash === input.currentTokenHash);
      if (!record || record.userId !== input.expectedUserId) {
        return { status: "not_found" };
      }

      if (record.revokedAt) {
        for (const token of refreshTokens) {
          if (token.userId === record.userId && !token.revokedAt) {
            token.revokedAt = new Date();
          }
        }
        return { status: "reused", userId: record.userId };
      }

      if (record.expiresAt.getTime() <= Date.now()) {
        record.revokedAt = new Date();
        return { status: "expired", userId: record.userId };
      }

      // Synchronous claim in single-threaded JS mirrors Prisma conditional updateMany.
      record.revokedAt = new Date();
      record.replacedByTokenHash = input.nextTokenHash;
      refreshTokens.push({
        id: id("rft"),
        userId: record.userId,
        tokenHash: input.nextTokenHash,
        expiresAt: input.nextExpiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
        createdAt: new Date(),
      });
      return { status: "rotated" };
    },
    async revokeRefreshToken(tokenHash, replacedByTokenHash) {
      const record = refreshTokens.find((t) => t.tokenHash === tokenHash && !t.revokedAt);
      if (record) {
        record.revokedAt = new Date();
        record.replacedByTokenHash = replacedByTokenHash ?? null;
      }
    },
    async revokeAllUserRefreshTokens(userId) {
      for (const token of refreshTokens) {
        if (token.userId === userId && !token.revokedAt) {
          token.revokedAt = new Date();
        }
      }
    },
    async linkGoogleAccount(userId, googleId) {
      const user = users.find((u) => u.id === userId);
      if (!user) {
        throw new AppError(404, "USER_NOT_FOUND", "User not found");
      }
      if (users.some((u) => u.id !== userId && u.googleId === googleId)) {
        throw new AppError(409, "CONFLICT", "This Google account is already linked to another user");
      }
      user.googleId = googleId;
      user.authProvider = "GOOGLE";
      user.passwordHash = null;
      user.updatedAt = new Date();
      return user;
    },
    async cleanupExpiredGuests(cutoffDate) {
      let removed = 0;
      for (let i = users.length - 1; i >= 0; i -= 1) {
        const u = users[i];
        if (
          u &&
          u.isDemo &&
          u.email.startsWith("guest_") &&
          u.email.endsWith("@guest.mitraa.local") &&
          u.createdAt.getTime() < cutoffDate.getTime()
        ) {
          users.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },
  };

  const profileRepository: ProfileRepository = {
    async getFullProfile(userId) {
      const user = users.find((u) => u.id === userId);
      if (!user) return null;
      const userResumes = resumes
        .filter((r) => r.userId === userId)
        .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());

      return {
        user,
        profile: profiles.find((p) => p.userId === userId) ?? null,
        skills: skills.filter((s) => s.userId === userId),
        education: educations.filter((e) => e.userId === userId),
        projects: projects.filter((p) => p.userId === userId),
        experience: experiences.filter((e) => e.userId === userId),
        resume: userResumes[0] ?? null,
        media: media.filter((m) => m.userId === userId),
        links: links
          .filter((l) => l.userId === userId)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()),
      };
    },
    async upsertProfile(userId, summary, name, preferences) {
      const user = users.find((u) => u.id === userId);
      if (!user) throw new Error("User not found");
      if (name) {
        user.name = name;
        user.updatedAt = new Date();
      }
      let profile = profiles.find((p) => p.userId === userId);
      if (!profile) {
        profile = {
          id: id("prf"),
          userId,
          summary,
          preferredRoles: preferences?.preferredRoles ?? [],
          location: preferences?.location ?? null,
          availability: preferences?.availability ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        profiles.push(profile);
      } else {
        profile.summary = summary;
        if (preferences?.preferredRoles !== undefined) {
          profile.preferredRoles = preferences.preferredRoles;
        }
        if (preferences?.location !== undefined) {
          profile.location = preferences.location;
        }
        if (preferences?.availability !== undefined) {
          profile.availability = preferences.availability;
        }
        profile.updatedAt = new Date();
      }
      return { user, profile };
    },

    async listSkills(userId) {
      return skills.filter((s) => s.userId === userId);
    },
    async createSkill(userId, name) {
      if (skills.some((s) => s.userId === userId && s.name === name)) {
        throw new AppError(409, "CONFLICT", "Skill already exists in your profile");
      }
      const skill: SkillEntity = { id: id("skl"), userId, name };
      skills.push(skill);
      return skill;
    },
    async updateSkill(userId, skillId, name) {
      const skill = skills.find((s) => s.id === skillId && s.userId === userId);
      if (!skill) return null;
      if (skills.some((s) => s.userId === userId && s.name === name && s.id !== skillId)) {
        throw new AppError(409, "CONFLICT", "Skill already exists in your profile");
      }
      skill.name = name;
      return skill;
    },
    async deleteSkill(userId, skillId) {
      const idx = skills.findIndex((s) => s.id === skillId && s.userId === userId);
      if (idx === -1) return false;
      skills.splice(idx, 1);
      return true;
    },

    async listEducation(userId) {
      return educations.filter((e) => e.userId === userId);
    },
    async createEducation(userId, data) {
      const item: EducationEntity = { id: id("edu"), userId, ...data };
      educations.push(item);
      return item;
    },
    async updateEducation(userId, eduId, data) {
      const item = educations.find((e) => e.id === eduId && e.userId === userId);
      if (!item) return null;
      Object.assign(item, data);
      return item;
    },
    async deleteEducation(userId, eduId) {
      const idx = educations.findIndex((e) => e.id === eduId && e.userId === userId);
      if (idx === -1) return false;
      educations.splice(idx, 1);
      return true;
    },

    async listProjects(userId) {
      return projects.filter((p) => p.userId === userId);
    },
    async createProject(userId, data) {
      const item: ProjectEntity = { id: id("prj"), userId, ...data };
      projects.push(item);
      return item;
    },
    async updateProject(userId, projId, data) {
      const item = projects.find((p) => p.id === projId && p.userId === userId);
      if (!item) return null;
      Object.assign(item, data);
      return item;
    },
    async deleteProject(userId, projId) {
      const idx = projects.findIndex((p) => p.id === projId && p.userId === userId);
      if (idx === -1) return false;
      projects.splice(idx, 1);
      return true;
    },

    async listExperience(userId) {
      return experiences.filter((e) => e.userId === userId);
    },
    async createExperience(userId, data) {
      const item: ExperienceEntity = { id: id("exp"), userId, ...data };
      experiences.push(item);
      return item;
    },
    async updateExperience(userId, expId, data) {
      const item = experiences.find((e) => e.id === expId && e.userId === userId);
      if (!item) return null;
      Object.assign(item, data);
      return item;
    },
    async deleteExperience(userId, expId) {
      const idx = experiences.findIndex((e) => e.id === expId && e.userId === userId);
      if (idx === -1) return false;
      experiences.splice(idx, 1);
      return true;
    },

    async getLatestResume(userId) {
      const sorted = resumes
        .filter((r) => r.userId === userId)
        .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
      return sorted[0] ?? null;
    },
    async listResumes(userId) {
      return resumes
        .filter((r) => r.userId === userId)
        .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
    },
    async saveResume(userId, input) {
      const resume: ResumeEntity = {
        id: id("res"),
        userId,
        fileUrl: input.fileUrl,
        extractedText: input.extractedText,
        uploadedAt: new Date(),
      };
      resumes.push(resume);
      return resume;
    },
    async deleteResume(userId, resumeId) {
      const idx = resumes.findIndex((r) => r.id === resumeId && r.userId === userId);
      if (idx === -1) return false;
      resumes.splice(idx, 1);
      return true;
    },

    async listMedia(userId) {
      return media.filter((m) => m.userId === userId);
    },
    async createMedia(userId, input) {
      const item: ProfileMediaEntity = { id: id("med"), userId, ...input };
      media.push(item);
      return item;
    },
    async deleteMedia(userId, mediaId) {
      const idx = media.findIndex((m) => m.id === mediaId && m.userId === userId);
      if (idx === -1) return false;
      media.splice(idx, 1);
      return true;
    },

    async listLinks(userId) {
      return links
        .filter((l) => l.userId === userId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
    },
    async createLink(userId, input) {
      const userLinks = links.filter((l) => l.userId === userId);
      const maxOrder = userLinks.reduce((m, l) => Math.max(m, l.sortOrder), -1);
      const now = new Date();
      const item: ProfessionalLinkEntity = {
        id: id("lnk"),
        userId,
        label: input.label,
        url: input.url,
        description: input.description,
        category: input.category,
        isActive: input.isActive,
        sortOrder: input.sortOrder ?? maxOrder + 1,
        createdAt: now,
        updatedAt: now,
      };
      links.push(item);
      return item;
    },
    async updateLink(userId, linkId, data) {
      const item = links.find((l) => l.id === linkId && l.userId === userId);
      if (!item) return null;
      Object.assign(item, data, { updatedAt: new Date() });
      return item;
    },
    async reorderLinks(userId, orderedIds) {
      const userLinks = links
        .filter((l) => l.userId === userId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
      const ownedSet = new Set(userLinks.map((l) => l.id));
      const finalOrder = [
        ...orderedIds.filter((oid) => ownedSet.has(oid)),
        ...userLinks.map((l) => l.id).filter((oid) => !orderedIds.includes(oid)),
      ];
      finalOrder.forEach((oid, idx) => {
        const match = links.find((l) => l.id === oid && l.userId === userId);
        if (match) {
          match.sortOrder = idx;
          match.updatedAt = new Date();
        }
      });
      return links
        .filter((l) => l.userId === userId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
    },
    async deleteLink(userId, linkId) {
      const idx = links.findIndex((l) => l.id === linkId && l.userId === userId);
      if (idx === -1) return false;
      links.splice(idx, 1);
      return true;
    },
  };

  const jobsRepository: JobsRepository = {
    async create(userId, data) {
      const now = new Date();
      const job: JobEntity = {
        id: id("job"),
        userId,
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      jobs.push(job);
      return job;
    },
    async list(userId, params) {
      const userJobs = jobs.filter((j) => j.userId === userId);
      const statusCounts = JOB_STATUS_VALUES.reduce(
        (acc, status) => {
          acc[status] = 0;
          return acc;
        },
        {} as Record<JobStatus, number>,
      );
      for (const j of userJobs) {
        statusCounts[j.status] += 1;
      }

      const search = params.search?.trim().toLowerCase();
      let filtered = userJobs.filter((j) => {
        if (params.status && j.status !== params.status) return false;
        if (
          search &&
          !j.company.toLowerCase().includes(search) &&
          !j.role.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      });

      filtered = filtered.sort((a, b) =>
        params.sort === "oldest"
          ? a.createdAt.getTime() - b.createdAt.getTime()
          : b.createdAt.getTime() - a.createdAt.getTime(),
      );

      const start = (params.page - 1) * params.limit;
      return {
        jobs: filtered.slice(start, start + params.limit),
        total: filtered.length,
        statusCounts,
      };
    },
    async findById(userId, jobId) {
      return jobs.find((j) => j.id === jobId && j.userId === userId) ?? null;
    },
    async update(userId, jobId, data) {
      const job = jobs.find((j) => j.id === jobId && j.userId === userId);
      if (!job) return null;
      Object.assign(job, data, { updatedAt: new Date() });
      return job;
    },
    async delete(userId, jobId) {
      const idx = jobs.findIndex((j) => j.id === jobId && j.userId === userId);
      if (idx === -1) return false;
      jobs.splice(idx, 1);
      return true;
    },
  };

  const referralsRepository: ReferralsRepository = {
    async create(userId, data) {
      const now = new Date();
      const contact: ReferralContactEntity = {
        id: id("ref"),
        userId,
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      referralContacts.push(contact);
      return contact;
    },
    async list(userId, params) {
      const userContacts = referralContacts.filter((c) => c.userId === userId);
      const companies = Array.from(new Set(userContacts.map((c) => c.company))).sort((a, b) =>
        a.localeCompare(b),
      );

      const search = params.search?.trim().toLowerCase();
      const companyFilter = params.company?.trim().toLowerCase();

      const filtered = userContacts
        .filter((c) => {
          if (companyFilter && c.company.toLowerCase() !== companyFilter) return false;
          if (search) {
            const matchesName = c.name.toLowerCase().includes(search);
            const matchesCompany = c.company.toLowerCase().includes(search);
            const matchesDesignation = (c.designation ?? "").toLowerCase().includes(search);
            if (!matchesName && !matchesCompany && !matchesDesignation) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      const start = (params.page - 1) * params.limit;
      return {
        referrals: filtered.slice(start, start + params.limit),
        companies,
        total: filtered.length,
      };
    },
    async findById(userId, refId) {
      return referralContacts.find((c) => c.id === refId && c.userId === userId) ?? null;
    },
    async findAllForDuplicateCheck(userId) {
      return referralContacts.filter((c) => c.userId === userId);
    },
    async update(userId, refId, data) {
      const contact = referralContacts.find((c) => c.id === refId && c.userId === userId);
      if (!contact) return null;
      Object.assign(contact, data, { updatedAt: new Date() });
      return contact;
    },
    async delete(userId, refId) {
      const idx = referralContacts.findIndex((c) => c.id === refId && c.userId === userId);
      if (idx === -1) return false;
      referralContacts.splice(idx, 1);
      return true;
    },
  };

  const gmailRepository: GmailRepository = {
    async findByUserId(userId) {
      return gmailConnections.find((g) => g.userId === userId) ?? null;
    },
    async upsert(userId, data) {
      const now = new Date();
      const validRefreshToken =
        typeof data.refreshTokenEncrypted === "string" && data.refreshTokenEncrypted.trim().length > 0
          ? data.refreshTokenEncrypted
          : null;
      const existing = gmailConnections.find((g) => g.userId === userId);
      if (existing) {
        existing.gmailEmail = data.gmailEmail;
        existing.accessTokenEncrypted = data.accessTokenEncrypted;
        if (validRefreshToken !== null) {
          existing.refreshTokenEncrypted = validRefreshToken;
        }
        existing.scope = data.scope;
        existing.tokenExpiresAt = data.tokenExpiresAt;
        existing.updatedAt = now;
        return existing;
      }
      const created: GmailConnectionEntity = {
        id: id("gml"),
        userId,
        gmailEmail: data.gmailEmail,
        accessTokenEncrypted: data.accessTokenEncrypted,
        refreshTokenEncrypted: validRefreshToken,
        scope: data.scope,
        tokenExpiresAt: data.tokenExpiresAt,
        connectedAt: now,
        updatedAt: now,
      };
      gmailConnections.push(created);
      return created;
    },
    async deleteByUserId(userId) {
      const idx = gmailConnections.findIndex((g) => g.userId === userId);
      if (idx === -1) return false;
      gmailConnections.splice(idx, 1);
      return true;
    },
    async findLogByIdempotencyKey(userId, idempotencyKey) {
      return (
        gmailLogs.find((l) => l.userId === userId && l.idempotencyKey === idempotencyKey) ?? null
      );
    },
    async listLogs(userId, limit = 50, jobId?: string) {
      return gmailLogs
        .filter((l) => l.userId === userId && (!jobId || l.jobId === jobId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, Math.min(Math.max(limit, 1), 100));
    },
    async createLog(data) {
      const record: GmailMessageLogEntity = {
        id: id("gmlog"),
        userId: data.userId,
        jobId: data.jobId ?? null,
        action: data.action,
        idempotencyKey: data.idempotencyKey ?? null,
        gmailDraftId: data.gmailDraftId ?? null,
        gmailMessageId: data.gmailMessageId ?? null,
        recipientEmail: data.recipientEmail,
        cc: data.cc ?? [],
        bcc: data.bcc ?? [],
        subject: data.subject,
        createdAt: new Date(),
      };
      gmailLogs.push(record);
      return record;
    },
  };

  const publicProfileRepository: PublicProfileRepository = {
    async findByUserId(userId) {
      return publicProfiles.find((p) => p.userId === userId) ?? null;
    },
    async findBySlug(slug) {
      return publicProfiles.find((p) => p.slug === slug) ?? null;
    },
    async findRedirectByOldSlug(oldSlug) {
      const redirect = publicProfileRedirects.find((r) => r.oldSlug === oldSlug);
      if (!redirect) return null;
      const target = publicProfiles.find((p) => p.id === redirect.publicProfileId);
      if (!target) return null;
      return { redirect, target };
    },
    async upsert(userId, data, previousSlugToRedirect) {
      const duplicate = publicProfiles.find((p) => p.slug === data.slug && p.userId !== userId);
      if (duplicate) {
        throw new AppError(409, "CONFLICT", "This username is already taken");
      }

      const redirectIdx = publicProfileRedirects.findIndex((r) => r.oldSlug === data.slug);
      if (redirectIdx !== -1) {
        const target = publicProfiles.find(
          (p) => p.id === publicProfileRedirects[redirectIdx]!.publicProfileId,
        );
        if (target && target.userId !== userId) {
          throw new AppError(
            409,
            "CONFLICT",
            "This username is reserved by an existing portfolio redirect",
          );
        }
        publicProfileRedirects.splice(redirectIdx, 1);
      }

      const now = new Date();
      let saved = publicProfiles.find((p) => p.userId === userId);
      if (!saved) {
        saved = {
          id: id("pub"),
          userId,
          slug: data.slug,
          isPublished: false,
          allowIndexing: data.allowIndexing,
          templateId: data.templateId,
          theme: data.theme,
          accentColor: data.accentColor,
          fontFamily: data.fontFamily,
          displayName: data.displayName,
          headline: data.headline,
          about: data.about,
          locationOverride: data.locationOverride,
          availabilityOverride: data.availabilityOverride,
          profileImage: data.profileImage,
          contactEmail: data.contactEmail,
          showContactEmail: data.showContactEmail,
          publicPhone: data.publicPhone,
          showPhone: data.showPhone,
          showAvailability: data.showAvailability,
          visibleSections: { ...data.visibleSections },
          featuredProjectIds: [...data.featuredProjectIds],
          hiddenProjectIds: [...data.hiddenProjectIds],
          visibleLinkIds: [...data.visibleLinkIds],
          certifications: Array.isArray(data.certifications) ? [...data.certifications] : [],
          achievements: Array.isArray(data.achievements) ? [...data.achievements] : [],
          careerSnapshot: data.careerSnapshot ?? null,
          overriddenFields: [...data.overriddenFields],
          lastSyncedAt: data.lastSyncedAt,
          createdAt: now,
          updatedAt: now,
        };
        publicProfiles.push(saved);
      } else {
        Object.assign(saved, {
          slug: data.slug,
          allowIndexing: data.allowIndexing,
          templateId: data.templateId,
          theme: data.theme,
          accentColor: data.accentColor,
          fontFamily: data.fontFamily,
          displayName: data.displayName,
          headline: data.headline,
          about: data.about,
          locationOverride: data.locationOverride,
          availabilityOverride: data.availabilityOverride,
          profileImage: data.profileImage,
          contactEmail: data.contactEmail,
          showContactEmail: data.showContactEmail,
          publicPhone: data.publicPhone,
          showPhone: data.showPhone,
          showAvailability: data.showAvailability,
          visibleSections: { ...data.visibleSections },
          featuredProjectIds: [...data.featuredProjectIds],
          hiddenProjectIds: [...data.hiddenProjectIds],
          visibleLinkIds: [...data.visibleLinkIds],
          certifications: Array.isArray(data.certifications) ? [...data.certifications] : [],
          achievements: Array.isArray(data.achievements) ? [...data.achievements] : [],
          careerSnapshot: data.careerSnapshot ?? null,
          overriddenFields: [...data.overriddenFields],
          lastSyncedAt: data.lastSyncedAt,
          updatedAt: now,
        });
      }

      if (previousSlugToRedirect && previousSlugToRedirect !== data.slug) {
        const existingRedirect = publicProfileRedirects.find(
          (r) => r.oldSlug === previousSlugToRedirect,
        );
        if (existingRedirect) {
          existingRedirect.publicProfileId = saved.id;
        } else {
          publicProfileRedirects.push({
            id: id("pred"),
            oldSlug: previousSlugToRedirect,
            publicProfileId: saved.id,
            createdAt: now,
          });
        }
      }

      return saved;
    },
    async setPublished(userId, isPublished) {
      const existing = publicProfiles.find((p) => p.userId === userId);
      if (!existing) return null;
      existing.isPublished = isPublished;
      existing.updatedAt = new Date();
      return existing;
    },
  };

  const discoveredContactRepository: DiscoveredContactRepository = {
    async listByUser(userId, filter) {
      return discoveredContacts
        .filter((c) => {
          if (c.userId !== userId) return false;
          if (filter?.jobId && c.jobId !== filter.jobId) return false;
          if (filter?.company && !c.company.toLowerCase().includes(filter.company.trim().toLowerCase())) {
            return false;
          }
          return true;
        })
        .sort((a, b) => b.confidenceScore - a.confidenceScore || b.discoveredAt.getTime() - a.discoveredAt.getTime());
    },
    async upsertMany(userId, items) {
      const out: DiscoveredContactEntity[] = [];
      for (const item of items) {
        const email = item.email.toLowerCase();
        const domain = item.domain.toLowerCase();
        const existing = discoveredContacts.find(
          (c) => c.userId === userId && c.domain === domain && c.email === email,
        );
        if (existing) {
          Object.assign(existing, item, { email, domain, discoveredAt: new Date() });
          out.push(existing);
        } else {
          const created: DiscoveredContactEntity = {
            id: id("dsc"),
            userId,
            ...item,
            email,
            domain,
            discoveredAt: new Date(),
          };
          discoveredContacts.push(created);
          out.push(created);
        }
      }
      return out;
    },
  };

  const composioRepository: ComposioConnectionRepository = {
    async findByUserAndToolkit(userId, toolkit) {
      const normalized = toolkit.trim().toLowerCase();
      return (
        composioConnections.find((c) => c.userId === userId && c.toolkit === normalized) ?? null
      );
    },
    async findByConnectedAccountId(connectedAccountId) {
      return composioConnections.find((c) => c.connectedAccountId === connectedAccountId) ?? null;
    },
    async upsert(userId, toolkit, data) {
      const normalized = toolkit.trim().toLowerCase();
      if (data.connectedAccountId) {
        const conflict = composioConnections.find(
          (c) =>
            c.connectedAccountId === data.connectedAccountId &&
            !(c.userId === userId && c.toolkit === normalized),
        );
        if (conflict) {
          throw new AppError(409, "CONFLICT", "Connected account ID is already linked to another user");
        }
      }
      const existing = composioConnections.find(
        (c) => c.userId === userId && c.toolkit === normalized,
      );
      const now = new Date();
      if (existing) {
        existing.authConfigId = data.authConfigId;
        if (data.sessionId !== undefined) existing.sessionId = data.sessionId;
        if (data.connectedAccountId !== undefined) {
          existing.connectedAccountId = data.connectedAccountId;
        }
        existing.status = data.status;
        if (data.connectedEmail !== undefined) existing.connectedEmail = data.connectedEmail;
        if (data.lastError !== undefined) existing.lastError = data.lastError;
        if (data.verifiedAt !== undefined) existing.verifiedAt = data.verifiedAt;
        existing.updatedAt = now;
        return existing;
      }
      const created: ComposioConnectionEntity = {
        id: id("cmp"),
        userId,
        toolkit: normalized,
        authConfigId: data.authConfigId,
        sessionId: data.sessionId ?? null,
        connectedAccountId: data.connectedAccountId ?? null,
        status: data.status,
        connectedEmail: data.connectedEmail ?? null,
        lastError: data.lastError ?? null,
        verifiedAt: data.verifiedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      composioConnections.push(created);
      return created;
    },
    async deleteByUserAndToolkit(userId, toolkit) {
      const normalized = toolkit.trim().toLowerCase();
      const idx = composioConnections.findIndex(
        (c) => c.userId === userId && c.toolkit === normalized,
      );
      if (idx === -1) return false;
      composioConnections.splice(idx, 1);
      return true;
    },
  };

  const strategyExecutionRepository: StrategyExecutionRepository = {
    async create(input) {
      const now = new Date();
      const created: StrategyExecutionEntity = {
        id: input.id ?? id("strat"),
        userId: input.userId,
        jobId: input.jobId,
        threadId: input.threadId,
        company: input.company,
        role: input.role,
        status: input.status,
        currentStep: input.currentStep,
        snapshot: structuredClone(input.snapshot),
        errorMessage: null,
        totalDurationMs: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      strategyExecutions.push(created);
      return structuredClone(created);
    },
    async findByIdAndUser(executionId, userId) {
      const found = strategyExecutions.find(
        (item) => item.id === executionId && item.userId === userId,
      );
      return found ? structuredClone(found) : null;
    },
    async findActiveByUserAndJob(userId, jobId) {
      const matches = strategyExecutions
        .filter((item) => item.userId === userId && item.jobId === jobId && item.status === "running")
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matches[0] ? structuredClone(matches[0]) : null;
    },
    async findLatestByUserAndJob(userId, jobId) {
      const matches = strategyExecutions
        .filter((item) => item.userId === userId && item.jobId === jobId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matches[0] ? structuredClone(matches[0]) : null;
    },
    async listByUser(userId, limit = 15, jobId) {
      return strategyExecutions
        .filter((item) => item.userId === userId && (!jobId || item.jobId === jobId))
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .map((item) => structuredClone(item));
    },
    async update(executionId, userId, data) {
      const found = strategyExecutions.find(
        (item) => item.id === executionId && item.userId === userId,
      );
      if (!found) return null;
      if (data.status !== undefined) found.status = data.status;
      if (data.currentStep !== undefined) found.currentStep = data.currentStep;
      if (data.snapshot !== undefined) found.snapshot = structuredClone(data.snapshot);
      if (data.errorMessage !== undefined) found.errorMessage = data.errorMessage;
      if (data.totalDurationMs !== undefined) found.totalDurationMs = data.totalDurationMs;
      if (data.completedAt !== undefined) found.completedAt = data.completedAt;
      found.updatedAt = new Date();
      return structuredClone(found);
    },
  };

  return {
    users,
    refreshTokens,
    jobs,
    referralContacts,
    gmailConnections,
    composioConnections,
    gmailLogs,
    discoveredContacts,
    publicProfiles,
    publicProfileRedirects,
    strategyExecutions,
    authRepository,
    profileRepository,
    jobsRepository,
    referralsRepository,
    gmailRepository,
    composioRepository,
    publicProfileRepository,
    discoveredContactRepository,
    strategyExecutionRepository,
  };
}
