import { prisma, Prisma, withTransientDbRetry } from "@applyflow/database";
import {
  JOB_STATUS_VALUES,
  type JobStatus,
  type StrategyExecutionSnapshot,
  type StrategyExecutionStatus,
  type StrategyStepName,
} from "@applyflow/shared";
import { AppError } from "../utils/appError.js";
import type {
  AuthRepository,
  ComposioConnectionRepository,
  DiscoveredContactRepository,
  GmailRepository,
  JobsRepository,
  ProfileRepository,
  PublicProfileRepository,
  ReferralsRepository,
  StrategyExecutionEntity,
  StrategyExecutionRepository,
} from "./contracts.js";

function handleUniqueViolation(error: unknown, message: string): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new AppError(409, "CONFLICT", message);
  }
  throw error;
}

function createEmptyStatusCounts(): Record<JobStatus, number> {
  return JOB_STATUS_VALUES.reduce(
    (acc, status) => {
      acc[status] = 0;
      return acc;
    },
    {} as Record<JobStatus, number>,
  );
}

export const prismaAuthRepository: AuthRepository = {
  findUserByEmail(email) {
    return withTransientDbRetry(() => prisma.user.findUnique({ where: { email: email.toLowerCase() } }));
  },

  findUserById(id) {
    return withTransientDbRetry(() => prisma.user.findUnique({ where: { id } }));
  },

  findUserByGoogleId(googleId) {
    return withTransientDbRetry(() => prisma.user.findUnique({ where: { googleId } }));
  },

  findUserByGoogleIdOrEmail(googleId, email) {
    return withTransientDbRetry(() =>
      prisma.user.findFirst({
        where: {
          OR: [{ googleId }, { email: email.toLowerCase() }],
        },
      }),
    );
  },

  async createUser(input) {
    try {
      return await prisma.user.create({
        data: {
          name: input.name,
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          authProvider: input.authProvider === "GUEST" ? "EMAIL" : input.authProvider,
          googleId: input.googleId ?? null,
          isDemo: input.isDemo ?? false,
          planTier: input.planTier ?? "FREE",
          profile: { create: { summary: "" } },
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(",")
          : String(error.meta?.target ?? "");
        const message = target.includes("googleId")
          ? "This Google account is already linked to another user"
          : "An account with this email already exists";
        throw new AppError(409, "CONFLICT", message);
      }
      throw error;
    }
  },

  async linkGoogleAccount(userId, googleId) {
    try {
      return await prisma.user.update({
        where: { id: userId },
        data: {
          googleId,
          authProvider: "GOOGLE",
          passwordHash: null,
        },
      });
    } catch (error) {
      handleUniqueViolation(error, "This Google account is already linked to another user");
    }
  },

  async cleanupExpiredGuests(cutoffDate) {
    const result = await prisma.user.deleteMany({
      where: {
        isDemo: true,
        email: {
          startsWith: "guest_",
          endsWith: "@guest.mitraa.local",
        },
        createdAt: { lt: cutoffDate },
      },
    });
    return result.count;
  },

  storeRefreshToken(input) {
    return prisma.refreshToken.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });
  },

  findRefreshTokenByHash(tokenHash) {
    return prisma.refreshToken.findUnique({ where: { tokenHash } });
  },

  async rotateRefreshToken(input) {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash: input.currentTokenHash },
      });

      if (!existing || existing.userId !== input.expectedUserId) {
        return { status: "not_found" } as const;
      }

      if (existing.revokedAt) {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return { status: "reused", userId: existing.userId } as const;
      }

      if (existing.expiresAt.getTime() <= Date.now()) {
        await tx.refreshToken.updateMany({
          where: { tokenHash: input.currentTokenHash, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return { status: "expired", userId: existing.userId } as const;
      }

      const claim = await tx.refreshToken.updateMany({
        where: {
          tokenHash: input.currentTokenHash,
          userId: input.expectedUserId,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
          replacedByTokenHash: input.nextTokenHash,
        },
      });

      if (claim.count !== 1) {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return { status: "reused", userId: existing.userId } as const;
      }

      await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: input.nextTokenHash,
          expiresAt: input.nextExpiresAt,
        },
      });

      return { status: "rotated" } as const;
    });
  },

  async revokeRefreshToken(tokenHash, replacedByTokenHash) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: {
        revokedAt: new Date(),
        replacedByTokenHash: replacedByTokenHash ?? null,
      },
    });
  },

  async revokeAllUserRefreshTokens(userId) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};

export const prismaProfileRepository: ProfileRepository = {
  async getFullProfile(userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        skills: { orderBy: { name: "asc" } },
        educations: { orderBy: { startDate: "desc" } },
        projects: { orderBy: { name: "asc" } },
        experiences: { orderBy: { startDate: "desc" } },
        resumes: { orderBy: { uploadedAt: "desc" }, take: 1 },
        profileMedia: { orderBy: { title: "asc" } },
        professionalLinks: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    });

    if (!user) return null;

    return {
      user,
      profile: user.profile,
      skills: user.skills,
      education: user.educations,
      projects: user.projects,
      experience: user.experiences,
      resume: user.resumes[0] ?? null,
      media: user.profileMedia,
      links: user.professionalLinks,
    };
  },

  async upsertProfile(userId, summary, name, preferences) {
    const profilePatch: Prisma.UserProfileUpdateInput = { summary };
    const profileCreate: Prisma.UserProfileUncheckedCreateInput = { userId, summary };
    if (preferences?.preferredRoles !== undefined) {
      profilePatch.preferredRoles = preferences.preferredRoles;
      profileCreate.preferredRoles = preferences.preferredRoles;
    }
    if (preferences?.location !== undefined) {
      profilePatch.location = preferences.location;
      profileCreate.location = preferences.location;
    }
    if (preferences?.availability !== undefined) {
      profilePatch.availability = preferences.availability;
      profileCreate.availability = preferences.availability;
    }

    try {
      const [user, profile] = await prisma.$transaction([
        name
          ? prisma.user.update({ where: { id: userId }, data: { name } })
          : prisma.user.findUniqueOrThrow({ where: { id: userId } }),
        prisma.userProfile.upsert({
          where: { userId },
          create: profileCreate,
          update: profilePatch,
        }),
      ]);
      return { user, profile };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new AppError(404, "USER_NOT_FOUND", "User account was not found");
      }
      throw error;
    }
  },

  listSkills(userId) {
    return prisma.skill.findMany({ where: { userId }, orderBy: { name: "asc" } });
  },
  async createSkill(userId, name) {
    try {
      return await prisma.skill.create({ data: { userId, name } });
    } catch (error) {
      handleUniqueViolation(error, "Skill already exists in your profile");
    }
  },
  async updateSkill(userId, id, name) {
    const existing = await prisma.skill.findFirst({ where: { id, userId } });
    if (!existing) return null;
    try {
      return await prisma.skill.update({ where: { id }, data: { name } });
    } catch (error) {
      handleUniqueViolation(error, "Skill already exists in your profile");
    }
  },
  async deleteSkill(userId, id) {
    const result = await prisma.skill.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  listEducation(userId) {
    return prisma.education.findMany({ where: { userId }, orderBy: { startDate: "desc" } });
  },
  createEducation(userId, data) {
    return prisma.education.create({ data: { userId, ...data } });
  },
  async updateEducation(userId, id, data) {
    const existing = await prisma.education.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.education.update({ where: { id }, data });
  },
  async deleteEducation(userId, id) {
    const result = await prisma.education.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  listProjects(userId) {
    return prisma.project.findMany({ where: { userId }, orderBy: { name: "asc" } });
  },
  createProject(userId, data) {
    return prisma.project.create({ data: { userId, ...data } });
  },
  async updateProject(userId, id, data) {
    const existing = await prisma.project.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.project.update({ where: { id }, data });
  },
  async deleteProject(userId, id) {
    const result = await prisma.project.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  listExperience(userId) {
    return prisma.experience.findMany({ where: { userId }, orderBy: { startDate: "desc" } });
  },
  createExperience(userId, data) {
    return prisma.experience.create({ data: { userId, ...data } });
  },
  async updateExperience(userId, id, data) {
    const existing = await prisma.experience.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.experience.update({ where: { id }, data });
  },
  async deleteExperience(userId, id) {
    const result = await prisma.experience.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  getLatestResume(userId) {
    return prisma.resume.findFirst({ where: { userId }, orderBy: { uploadedAt: "desc" } });
  },
  listResumes(userId) {
    return prisma.resume.findMany({ where: { userId }, orderBy: { uploadedAt: "desc" } });
  },
  saveResume(userId, input) {
    return prisma.resume.create({
      data: {
        userId,
        fileUrl: input.fileUrl,
        extractedText: input.extractedText,
      },
    });
  },
  async deleteResume(userId, id) {
    const result = await prisma.resume.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  listMedia(userId) {
    return prisma.profileMedia.findMany({ where: { userId }, orderBy: { title: "asc" } });
  },
  createMedia(userId, input) {
    return prisma.profileMedia.create({ data: { userId, ...input } });
  },
  async deleteMedia(userId, id) {
    const result = await prisma.profileMedia.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },

  listLinks(userId) {
    return prisma.professionalLink.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  },
  async createLink(userId, input) {
    let sortOrder = input.sortOrder;
    if (sortOrder === undefined) {
      const last = await prisma.professionalLink.findFirst({
        where: { userId },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = last ? last.sortOrder + 1 : 0;
    }
    return prisma.professionalLink.create({
      data: {
        userId,
        label: input.label,
        url: input.url,
        description: input.description,
        category: input.category,
        isActive: input.isActive,
        sortOrder,
      },
    });
  },
  async updateLink(userId, id, data) {
    const existing = await prisma.professionalLink.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.professionalLink.update({ where: { id }, data });
  },
  async reorderLinks(userId, orderedIds) {
    const existing = await prisma.professionalLink.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    const ownedSet = new Set(existing.map((item) => item.id));
    const finalOrder = [
      ...orderedIds.filter((id) => ownedSet.has(id)),
      ...existing.map((item) => item.id).filter((id) => !orderedIds.includes(id)),
    ];

    await prisma.$transaction(
      finalOrder.map((id, index) =>
        prisma.professionalLink.updateMany({
          where: { id, userId },
          data: { sortOrder: index },
        }),
      ),
    );

    return prisma.professionalLink.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  },
  async deleteLink(userId, id) {
    const result = await prisma.professionalLink.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },
};

export const prismaJobsRepository: JobsRepository = {
  create(userId, data) {
    return prisma.job.create({
      data: {
        userId,
        ...data,
      },
    });
  },

  async list(userId, params) {
    const search = params.search?.trim();
    const where: Prisma.JobWhereInput = {
      userId,
      ...(params.status ? { status: params.status } : {}),
      ...(search
        ? {
            OR: [
              { company: { contains: search, mode: "insensitive" } },
              { role: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [jobs, total, groupedCounts] = await prisma.$transaction([
      prisma.job.findMany({
        where,
        orderBy: { createdAt: params.sort === "oldest" ? "asc" : "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.job.count({ where }),
      prisma.job.groupBy({
        by: ["status"],
        where: { userId },
        _count: { status: true },
        orderBy: { status: "asc" },
      }),
    ]);

    const statusCounts = createEmptyStatusCounts();
    for (const row of groupedCounts) {
      statusCounts[row.status] =
        typeof row._count === "object" && row._count !== null ? (row._count.status ?? 0) : 0;
    }

    return { jobs, total, statusCounts };
  },

  findById(userId, id) {
    return withTransientDbRetry(() => prisma.job.findFirst({ where: { id, userId } }));
  },

  async update(userId, id, data) {
    const existing = await prisma.job.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.job.update({ where: { id }, data });
  },

  async delete(userId, id) {
    const result = await prisma.job.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },
};

export const prismaReferralsRepository: ReferralsRepository = {
  create(userId, data) {
    return prisma.referralContact.create({
      data: {
        userId,
        ...data,
      },
    });
  },

  async list(userId, params) {
    const search = params.search?.trim();
    const company = params.company?.trim();

    const where: Prisma.ReferralContactWhereInput = {
      userId,
      ...(company ? { company: { equals: company, mode: "insensitive" } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { company: { contains: search, mode: "insensitive" } },
              { designation: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [referrals, total, companyRows] = await prisma.$transaction([
      prisma.referralContact.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.referralContact.count({ where }),
      prisma.referralContact.findMany({
        where: { userId },
        select: { company: true },
        distinct: ["company"],
        orderBy: { company: "asc" },
      }),
    ]);

    return {
      referrals,
      companies: companyRows.map((row) => row.company),
      total,
    };
  },

  findById(userId, id) {
    return prisma.referralContact.findFirst({ where: { id, userId } });
  },

  findAllForDuplicateCheck(userId) {
    return prisma.referralContact.findMany({ where: { userId } });
  },

  async update(userId, id, data) {
    const existing = await prisma.referralContact.findFirst({ where: { id, userId } });
    if (!existing) return null;
    return prisma.referralContact.update({ where: { id }, data });
  },

  async delete(userId, id) {
    const result = await prisma.referralContact.deleteMany({ where: { id, userId } });
    return result.count > 0;
  },
};

export const prismaGmailRepository: GmailRepository = {
  findByUserId(userId) {
    return prisma.gmailConnection.findUnique({ where: { userId } });
  },

  upsert(userId, data) {
    const validRefreshToken =
      typeof data.refreshTokenEncrypted === "string" && data.refreshTokenEncrypted.trim().length > 0
        ? data.refreshTokenEncrypted
        : null;

    return prisma.gmailConnection.upsert({
      where: { userId },
      create: {
        userId,
        gmailEmail: data.gmailEmail,
        accessTokenEncrypted: data.accessTokenEncrypted,
        refreshTokenEncrypted: validRefreshToken,
        scope: data.scope,
        tokenExpiresAt: data.tokenExpiresAt,
        connectedAt: new Date(),
      },
      update: {
        gmailEmail: data.gmailEmail,
        accessTokenEncrypted: data.accessTokenEncrypted,
        // Keep existing encrypted refresh token if Google omits it or sends empty on re-consent.
        ...(validRefreshToken !== null ? { refreshTokenEncrypted: validRefreshToken } : {}),
        scope: data.scope,
        tokenExpiresAt: data.tokenExpiresAt,
      },
    });
  },

  async deleteByUserId(userId) {
    const result = await prisma.gmailConnection.deleteMany({ where: { userId } });
    return result.count > 0;
  },

  findLogByIdempotencyKey(userId, idempotencyKey) {
    return prisma.gmailMessageLog.findUnique({
      where: {
        userId_idempotencyKey: { userId, idempotencyKey },
      },
    });
  },

  listLogs(userId, limit = 50, jobId?: string) {
    return prisma.gmailMessageLog.findMany({
      where: {
        userId,
        ...(jobId ? { jobId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 100),
    });
  },

  async createLog(data) {
    try {
      return await prisma.gmailMessageLog.create({
        data: {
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
        },
      });
    } catch (error) {
      handleUniqueViolation(error, "Message already logged for this idempotency key");
    }
  },
};

export const prismaPublicProfileRepository: PublicProfileRepository = {
  findByUserId(userId) {
    return prisma.publicProfile.findUnique({ where: { userId } });
  },

  findBySlug(slug) {
    return prisma.publicProfile.findUnique({ where: { slug } });
  },

  async findRedirectByOldSlug(oldSlug) {
    const row = await prisma.publicProfileSlugRedirect.findUnique({
      where: { oldSlug },
      include: { publicProfile: true },
    });
    if (!row) return null;
    const { publicProfile, ...redirect } = row;
    return { redirect, target: publicProfile };
  },

  async upsert(userId, data, previousSlugToRedirect) {
    try {
      return await prisma.$transaction(async (tx) => {
        const conflictingRedirect = await tx.publicProfileSlugRedirect.findUnique({
          where: { oldSlug: data.slug },
          include: { publicProfile: { select: { userId: true } } },
        });
        if (conflictingRedirect) {
          if (conflictingRedirect.publicProfile.userId !== userId) {
            throw new AppError(
              409,
              "CONFLICT",
              "This username is reserved by an existing portfolio redirect",
            );
          }
          await tx.publicProfileSlugRedirect.delete({ where: { id: conflictingRedirect.id } });
        }

        const saved = await tx.publicProfile.upsert({
          where: { userId },
          create: {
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
            visibleSections: data.visibleSections as Prisma.InputJsonValue,
            featuredProjectIds: data.featuredProjectIds,
            hiddenProjectIds: data.hiddenProjectIds,
            visibleLinkIds: data.visibleLinkIds,
            certifications: (data.certifications ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            achievements: (data.achievements ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            careerSnapshot: (data.careerSnapshot ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            overriddenFields: data.overriddenFields,
            lastSyncedAt: data.lastSyncedAt,
          },
          update: {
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
            visibleSections: data.visibleSections as Prisma.InputJsonValue,
            featuredProjectIds: data.featuredProjectIds,
            hiddenProjectIds: data.hiddenProjectIds,
            visibleLinkIds: data.visibleLinkIds,
            certifications: (data.certifications ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            achievements: (data.achievements ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            careerSnapshot: (data.careerSnapshot ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            overriddenFields: data.overriddenFields,
            lastSyncedAt: data.lastSyncedAt,
          },
        });

        if (previousSlugToRedirect && previousSlugToRedirect !== data.slug) {
          await tx.publicProfileSlugRedirect.upsert({
            where: { oldSlug: previousSlugToRedirect },
            create: { oldSlug: previousSlugToRedirect, publicProfileId: saved.id },
            update: { publicProfileId: saved.id },
          });
        }

        return saved;
      });
    } catch (error) {
      handleUniqueViolation(error, "This username is already taken");
    }
  },

  async setPublished(userId, isPublished) {
    const existing = await prisma.publicProfile.findUnique({ where: { userId } });
    if (!existing) return null;
    return prisma.publicProfile.update({
      where: { userId },
      data: { isPublished },
    });
  },
};

export const prismaDiscoveredContactRepository: DiscoveredContactRepository = {
  listByUser(userId, filter) {
    return prisma.discoveredContact.findMany({
      where: {
        userId,
        ...(filter?.jobId ? { jobId: filter.jobId } : {}),
        ...(filter?.company
          ? { company: { contains: filter.company.trim(), mode: "insensitive" } }
          : {}),
      },
      orderBy: [{ confidenceScore: "desc" }, { discoveredAt: "desc" }],
      take: 100,
    });
  },

  async upsertMany(userId, items) {
    const results = [];
    for (const item of items) {
      const normalizedEmail = item.email.toLowerCase();
      const normalizedDomain = item.domain.toLowerCase();
      const saved = await prisma.discoveredContact.upsert({
        where: {
          userId_domain_email: {
            userId,
            domain: normalizedDomain,
            email: normalizedEmail,
          },
        },
        create: {
          userId,
          jobId: item.jobId,
          company: item.company,
          domain: normalizedDomain,
          name: item.name,
          designation: item.designation,
          email: normalizedEmail,
          sourceUrl: item.sourceUrl,
          verificationStatus: item.verificationStatus,
          confidenceScore: item.confidenceScore,
        },
        update: {
          jobId: item.jobId ?? undefined,
          company: item.company,
          name: item.name ?? undefined,
          designation: item.designation,
          sourceUrl: item.sourceUrl,
          verificationStatus: item.verificationStatus,
          confidenceScore: item.confidenceScore,
          discoveredAt: new Date(),
        },
      });
      results.push(saved);
    }
    return results;
  },
};

export const prismaComposioRepository: ComposioConnectionRepository = {
  findByUserAndToolkit(userId, toolkit) {
    return prisma.composioConnection.findUnique({
      where: {
        userId_toolkit: {
          userId,
          toolkit: toolkit.trim().toLowerCase(),
        },
      },
    });
  },

  findByConnectedAccountId(connectedAccountId) {
    return prisma.composioConnection.findUnique({
      where: { connectedAccountId },
    });
  },

  async upsert(userId, toolkit, data) {
    const normalizedToolkit = toolkit.trim().toLowerCase();
    try {
      return await prisma.composioConnection.upsert({
        where: {
          userId_toolkit: {
            userId,
            toolkit: normalizedToolkit,
          },
        },
        create: {
          userId,
          toolkit: normalizedToolkit,
          authConfigId: data.authConfigId,
          sessionId: data.sessionId ?? null,
          connectedAccountId: data.connectedAccountId ?? null,
          status: data.status,
          connectedEmail: data.connectedEmail ?? null,
          lastError: data.lastError ?? null,
          verifiedAt: data.verifiedAt ?? null,
        },
        update: {
          authConfigId: data.authConfigId,
          ...(data.sessionId !== undefined ? { sessionId: data.sessionId } : {}),
          ...(data.connectedAccountId !== undefined
            ? { connectedAccountId: data.connectedAccountId }
            : {}),
          status: data.status,
          ...(data.connectedEmail !== undefined ? { connectedEmail: data.connectedEmail } : {}),
          ...(data.lastError !== undefined ? { lastError: data.lastError } : {}),
          ...(data.verifiedAt !== undefined ? { verifiedAt: data.verifiedAt } : {}),
        },
      });
    } catch (error) {
      handleUniqueViolation(error, "Connected account ID is already linked to another user");
    }
  },

  async deleteByUserAndToolkit(userId, toolkit) {
    const result = await prisma.composioConnection.deleteMany({
      where: {
        userId,
        toolkit: toolkit.trim().toLowerCase(),
      },
    });
    return result.count > 0;
  },
};

function mapStrategyExecutionRow(row: {
  id: string;
  userId: string;
  jobId: string;
  threadId: string;
  company: string;
  role: string;
  status: string;
  currentStep: string | null;
  snapshot: Prisma.JsonValue;
  errorMessage: string | null;
  totalDurationMs: number | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): StrategyExecutionEntity {
  return {
    id: row.id,
    userId: row.userId,
    jobId: row.jobId,
    threadId: row.threadId,
    company: row.company,
    role: row.role,
    status: row.status as StrategyExecutionStatus,
    currentStep: (row.currentStep as StrategyStepName | null) ?? null,
    snapshot: row.snapshot as unknown as StrategyExecutionSnapshot,
    errorMessage: row.errorMessage,
    totalDurationMs: row.totalDurationMs,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const prismaStrategyExecutionRepository: StrategyExecutionRepository = {
  async create(input) {
    const created = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          userId: input.userId,
          jobId: input.jobId,
          threadId: input.threadId,
          company: input.company,
          role: input.role,
          status: input.status,
          currentStep: input.currentStep,
          snapshot: input.snapshot as unknown as Prisma.InputJsonValue,
        },
      }),
    );
    return mapStrategyExecutionRow(created);
  },

  async findByIdAndUser(id, userId) {
    const row = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.findFirst({
        where: { id, userId },
      }),
    );
    return row ? mapStrategyExecutionRow(row) : null;
  },

  async findActiveByUserAndJob(userId, jobId) {
    const row = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.findFirst({
        where: { userId, jobId, status: "running" },
        orderBy: { createdAt: "desc" },
      }),
    );
    return row ? mapStrategyExecutionRow(row) : null;
  },

  async findLatestByUserAndJob(userId, jobId) {
    const row = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.findFirst({
        where: { userId, jobId },
        orderBy: { createdAt: "desc" },
      }),
    );
    return row ? mapStrategyExecutionRow(row) : null;
  },

  async listByUser(userId, limit = 15, jobId) {
    const rows = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.findMany({
        where: {
          userId,
          ...(jobId ? { jobId } : {}),
        },
        orderBy: { updatedAt: "desc" },
        take: limit,
      }),
    );
    return rows.map(mapStrategyExecutionRow);
  },

  async update(id, userId, data) {
    const existing = await prisma.applicationStrategyExecution.findFirst({
      where: { id, userId },
    });
    if (!existing) return null;

    const updated = await withTransientDbRetry(() =>
      prisma.applicationStrategyExecution.update({
        where: { id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.currentStep !== undefined ? { currentStep: data.currentStep } : {}),
          ...(data.snapshot !== undefined
            ? { snapshot: data.snapshot as unknown as Prisma.InputJsonValue }
            : {}),
          ...(data.errorMessage !== undefined ? { errorMessage: data.errorMessage } : {}),
          ...(data.totalDurationMs !== undefined
            ? { totalDurationMs: data.totalDurationMs }
            : {}),
          ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
        },
      }),
    );
    return mapStrategyExecutionRow(updated);
  },
};
