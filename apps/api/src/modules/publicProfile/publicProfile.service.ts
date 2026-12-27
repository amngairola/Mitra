import {
  DEFAULT_PUBLIC_VISIBLE_SECTIONS,
  publicSlugSchema,
  publicVisibleSectionsSchema,
  RESERVED_PUBLIC_SLUGS,
  type PublicPortfolioDTO,
  type PublicPortfolioLinkDTO,
  type PublicPortfolioProjectDTO,
  type PublicPortfolioVideoDTO,
  type PublicProfileCheckSlugResponse,
  type PublicProfileMeResponse,
  type PublicProfileOwnerPreviewResponse,
  type PublicProfileSettingsDTO,
  type PublicVisibleSections,
  type UpsertPublicProfileRequest,
} from "@applyflow/shared";
import type { ProfileRepository, PublicProfileEntity, PublicProfileRepository } from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";

function getSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeVisibleSections(raw: unknown): PublicVisibleSections {
  const parsed = publicVisibleSectionsSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS };
}

function toSettingsDTO(entity: PublicProfileEntity): PublicProfileSettingsDTO {
  return {
    slug: entity.slug,
    isPublished: entity.isPublished,
    allowIndexing: entity.allowIndexing,
    headline: entity.headline,
    about: entity.about,
    profileImage: entity.profileImage,
    contactEmail: entity.contactEmail,
    showContactEmail: entity.showContactEmail,
    showAvailability: entity.showAvailability,
    visibleSections: normalizeVisibleSections(entity.visibleSections),
    featuredProjectIds: entity.featuredProjectIds,
    hiddenProjectIds: entity.hiddenProjectIds,
    visibleLinkIds: entity.visibleLinkIds,
    updatedAt: entity.updatedAt.toISOString(),
  };
}

function slugifyBase(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (cleaned.length < 3 || RESERVED_PUBLIC_SLUGS.has(cleaned)) {
    return "developer";
  }
  return cleaned;
}

const SECTION_LABELS: Array<{ key: keyof PublicVisibleSections; label: string }> = [
  { key: "profileImage", label: "Profile picture" },
  { key: "name", label: "Name" },
  { key: "headline", label: "Headline" },
  { key: "about", label: "About" },
  { key: "location", label: "Location" },
  { key: "skills", label: "Technical skills" },
  { key: "experience", label: "Experience" },
  { key: "projects", label: "Projects" },
  { key: "projectLinks", label: "Project links" },
  { key: "education", label: "Education" },
  { key: "professionalLinks", label: "Professional links" },
  { key: "resumeLink", label: "Resume link" },
  { key: "introVideo", label: "Introduction video" },
  { key: "walkthroughVideos", label: "Project walkthrough videos" },
  { key: "contactEmail", label: "Contact email" },
];

type OwnerFullProfile = NonNullable<Awaited<ReturnType<ProfileRepository["getFullProfile"]>>>;

/**
 * Shared projection builder for BOTH public portfolio responses and owner preview.
 * Strictly opt-in: never emits DB IDs, userId, private account email (User.email),
 * resume fileUrl/extractedText, jobs, referrals, or Gmail data.
 */
function buildPublicPortfolioDTO(
  settings: PublicProfileEntity | null,
  full: OwnerFullProfile,
  fallbackSlug: string,
): PublicPortfolioDTO {
  const visible = settings
    ? normalizeVisibleSections(settings.visibleSections)
    : DEFAULT_PUBLIC_VISIBLE_SECTIONS;

  const visibleLinkSet = new Set(settings?.visibleLinkIds ?? []);
  const hiddenProjectSet = new Set(settings?.hiddenProjectIds ?? []);
  const featuredOrder = settings?.featuredProjectIds ?? [];
  const featuredSet = new Set(featuredOrder);

  const safeProfileImage = visible.profileImage ? getSafeHttpUrl(settings?.profileImage) : null;
  const safeContactEmail =
    settings?.showContactEmail && visible.contactEmail && settings.contactEmail?.trim()
      ? settings.contactEmail.trim()
      : null;

  const activeVisibleLinks = full.links.filter(
    (link) => link.isActive && visibleLinkSet.has(link.id) && Boolean(getSafeHttpUrl(link.url)),
  );

  let resumeLink: PublicPortfolioLinkDTO | null = null;
  if (visible.resumeLink) {
    const resumeEntity = activeVisibleLinks.find((link) => link.category === "RESUME");
    if (resumeEntity) {
      resumeLink = {
        label: resumeEntity.label,
        url: getSafeHttpUrl(resumeEntity.url)!,
        description: resumeEntity.description,
        category: resumeEntity.category,
      };
    }
  }

  const links: PublicPortfolioLinkDTO[] = visible.professionalLinks
    ? activeVisibleLinks
        .filter(
          (link) =>
            link.category !== "RESUME" &&
            link.category !== "INTRO_VIDEO" &&
            link.category !== "WALKTHROUGH_VIDEO",
        )
        .map((link) => ({
          label: link.label,
          url: getSafeHttpUrl(link.url)!,
          description: link.description,
          category: link.category,
        }))
    : [];

  const videos: PublicPortfolioVideoDTO[] = [];
  const seenVideoUrls = new Set<string>();
  const pushVideo = (type: "INTRO_VIDEO" | "PROJECT_VIDEO", title: string, rawUrl: string) => {
    const safeUrl = getSafeHttpUrl(rawUrl);
    if (!safeUrl || seenVideoUrls.has(safeUrl)) return;
    seenVideoUrls.add(safeUrl);
    videos.push({ type, title, url: safeUrl });
  };

  if (visible.introVideo) {
    for (const item of full.media) {
      if (item.type === "INTRO_VIDEO") pushVideo("INTRO_VIDEO", item.title, item.mediaUrl);
    }
    for (const link of activeVisibleLinks) {
      if (link.category === "INTRO_VIDEO") pushVideo("INTRO_VIDEO", link.label, link.url);
    }
  }

  if (visible.walkthroughVideos) {
    for (const item of full.media) {
      if (item.type === "PROJECT_VIDEO") pushVideo("PROJECT_VIDEO", item.title, item.mediaUrl);
    }
    for (const link of activeVisibleLinks) {
      if (link.category === "WALKTHROUGH_VIDEO") pushVideo("PROJECT_VIDEO", link.label, link.url);
    }
  }

  let projects: PublicPortfolioProjectDTO[] = [];
  if (visible.projects) {
    const visibleProjects = full.projects.filter((project) => !hiddenProjectSet.has(project.id));
    const orderIndex = new Map(featuredOrder.map((pid, idx) => [pid, idx]));
    const ordered = [...visibleProjects].sort((a, b) => {
      const aFeatured = featuredSet.has(a.id);
      const bFeatured = featuredSet.has(b.id);
      if (aFeatured && bFeatured) {
        return (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0);
      }
      if (aFeatured) return -1;
      if (bFeatured) return 1;
      return a.name.localeCompare(b.name);
    });

    projects = ordered.map((project) => ({
      name: project.name,
      description: project.description,
      technologies: project.technologies,
      githubUrl: visible.projectLinks ? getSafeHttpUrl(project.githubUrl) : null,
      projectUrl: visible.projectLinks ? getSafeHttpUrl(project.projectUrl) : null,
      featured: featuredSet.has(project.id),
    }));
  }

  return {
    slug: settings?.slug ?? fallbackSlug,
    allowIndexing: settings?.allowIndexing ?? true,
    name: visible.name ? full.user.name : null,
    headline: visible.headline ? settings?.headline?.trim() || null : null,
    about: visible.about ? settings?.about?.trim() || full.profile?.summary?.trim() || null : null,
    profileImage: safeProfileImage,
    location: visible.location ? full.profile?.location?.trim() || null : null,
    availability: settings?.showAvailability ? full.profile?.availability?.trim() || null : null,
    contactEmail: safeContactEmail,
    skills: visible.skills ? full.skills.map((skill) => skill.name) : [],
    experience: visible.experience
      ? full.experience.map((exp) => ({
          company: exp.company,
          designation: exp.designation,
          description: exp.description,
          startDate: exp.startDate ? exp.startDate.toISOString() : null,
          endDate: exp.endDate ? exp.endDate.toISOString() : null,
        }))
      : [],
    education: visible.education
      ? full.education.map((edu) => ({
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy,
          startDate: edu.startDate ? edu.startDate.toISOString() : null,
          endDate: edu.endDate ? edu.endDate.toISOString() : null,
          description: edu.description,
        }))
      : [],
    projects,
    links,
    resumeLink,
    videos,
  };
}

export class PublicProfileService {
  constructor(
    private readonly publicProfileRepository: PublicProfileRepository,
    private readonly profileRepository: ProfileRepository,
  ) {}

  private async suggestUniqueSlug(userId: string, name: string): Promise<string> {
    const base = slugifyBase(name);
    const firstCheck = await this.checkSlug(base, userId);
    if (firstCheck.available) return base;

    for (let i = 2; i <= 50; i += 1) {
      const candidate = `${base.slice(0, 42)}-${i}`;
      const check = await this.checkSlug(candidate, userId);
      if (check.available) return candidate;
    }

    return `${base.slice(0, 36)}-${userId.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  }

  async getMySettings(userId: string): Promise<PublicProfileMeResponse> {
    const [existing, full] = await Promise.all([
      this.publicProfileRepository.findByUserId(userId),
      this.profileRepository.getFullProfile(userId),
    ]);
    if (!full) {
      throw new AppError(404, "NOT_FOUND", "User account not found");
    }

    const suggestedSlug = existing
      ? existing.slug
      : await this.suggestUniqueSlug(userId, full.user.name);

    return {
      settings: existing ? toSettingsDTO(existing) : null,
      suggestedSlug,
    };
  }

  async checkSlug(rawSlug: string, currentUserId?: string): Promise<PublicProfileCheckSlugResponse> {
    const normalized = rawSlug.trim().toLowerCase();
    const parsed = publicSlugSchema.safeParse(normalized);
    if (!parsed.success) {
      return {
        slug: normalized,
        available: false,
        reason: parsed.error.issues[0]?.message ?? "Invalid username format",
      };
    }

    const slug = parsed.data;
    const active = await this.publicProfileRepository.findBySlug(slug);
    if (active && active.userId !== currentUserId) {
      return {
        slug,
        available: false,
        reason: "This username is already taken",
      };
    }

    const redirect = await this.publicProfileRepository.findRedirectByOldSlug(slug);
    if (redirect && redirect.target.userId !== currentUserId && redirect.target.isPublished) {
      return {
        slug,
        available: false,
        reason: "This username is reserved by an existing portfolio redirect",
      };
    }

    return { slug, available: true };
  }

  async upsertMySettings(
    userId: string,
    input: UpsertPublicProfileRequest,
  ): Promise<PublicProfileSettingsDTO> {
    const availability = await this.checkSlug(input.slug, userId);
    if (!availability.available) {
      throw new AppError(409, "CONFLICT", availability.reason ?? "This username is already taken");
    }

    const [existing, full] = await Promise.all([
      this.publicProfileRepository.findByUserId(userId),
      this.profileRepository.getFullProfile(userId),
    ]);
    if (!full) {
      throw new AppError(404, "NOT_FOUND", "User account not found");
    }

    const ownedProjectIds = new Set(full.projects.map((p) => p.id));
    const ownedLinkIds = new Set(full.links.map((l) => l.id));

    const dedupe = (ids: string[]) => Array.from(new Set(ids));
    const rawHidden = input.hiddenProjectIds ?? existing?.hiddenProjectIds ?? [];
    const hiddenProjectIds = dedupe(rawHidden.filter((pid) => ownedProjectIds.has(pid)));
    const hiddenSet = new Set(hiddenProjectIds);

    const rawFeatured = input.featuredProjectIds ?? existing?.featuredProjectIds ?? [];
    const featuredProjectIds = dedupe(
      rawFeatured.filter((pid) => ownedProjectIds.has(pid) && !hiddenSet.has(pid)),
    );

    const rawVisibleLinks = input.visibleLinkIds ?? existing?.visibleLinkIds ?? [];
    const visibleLinkIds = dedupe(rawVisibleLinks.filter((lid) => ownedLinkIds.has(lid)));

    const visibleSections = input.visibleSections
      ? { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS, ...input.visibleSections }
      : existing
        ? normalizeVisibleSections(existing.visibleSections)
        : { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS };

    const previousSlugToRedirect =
      existing && existing.slug !== availability.slug ? existing.slug : null;

    const saved = await this.publicProfileRepository.upsert(
      userId,
      {
        slug: availability.slug,
        allowIndexing: input.allowIndexing ?? existing?.allowIndexing ?? true,
        headline:
          input.headline !== undefined
            ? input.headline?.trim() || null
            : (existing?.headline ?? null),
        about:
          input.about !== undefined ? input.about?.trim() || null : (existing?.about ?? null),
        profileImage:
          input.profileImage !== undefined
            ? getSafeHttpUrl(input.profileImage)
            : (existing?.profileImage ?? null),
        contactEmail:
          input.contactEmail !== undefined
            ? input.contactEmail?.trim() || null
            : (existing?.contactEmail ?? null),
        showContactEmail: input.showContactEmail ?? existing?.showContactEmail ?? false,
        showAvailability: input.showAvailability ?? existing?.showAvailability ?? false,
        visibleSections,
        featuredProjectIds,
        hiddenProjectIds,
        visibleLinkIds,
      },
      previousSlugToRedirect,
    );

    return toSettingsDTO(saved);
  }

  async setPublished(userId: string, isPublished: boolean): Promise<PublicProfileSettingsDTO> {
    const updated = await this.publicProfileRepository.setPublished(userId, isPublished);
    if (!updated) {
      throw new AppError(
        400,
        "NOT_CONFIGURED",
        "Save your public portfolio settings and username before publishing.",
      );
    }
    return toSettingsDTO(updated);
  }

  async getOwnerPreview(userId: string): Promise<PublicProfileOwnerPreviewResponse> {
    const [settings, full] = await Promise.all([
      this.publicProfileRepository.findByUserId(userId),
      this.profileRepository.getFullProfile(userId),
    ]);
    if (!full) {
      throw new AppError(404, "NOT_FOUND", "User account not found");
    }

    const fallbackSlug = settings?.slug ?? slugifyBase(full.user.name);
    const visible = settings
      ? normalizeVisibleSections(settings.visibleSections)
      : DEFAULT_PUBLIC_VISIBLE_SECTIONS;

    const hiddenSections = SECTION_LABELS.filter(({ key }) => !visible[key]).map(
      ({ label }) => label,
    );

    return {
      isPublished: settings?.isPublished ?? false,
      settings: settings ? toSettingsDTO(settings) : null,
      portfolio: buildPublicPortfolioDTO(settings, full, fallbackSlug),
      hiddenSections,
    };
  }

  async getPublicBySlug(
    rawSlug: string,
  ): Promise<{ portfolio: PublicPortfolioDTO } | { redirectTo: string }> {
    const normalized = rawSlug.trim().toLowerCase();
    const parsed = publicSlugSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new AppError(404, "NOT_FOUND", "Public portfolio not found");
    }

    const slug = parsed.data;
    const settings = await this.publicProfileRepository.findBySlug(slug);
    if (settings) {
      if (!settings.isPublished) {
        throw new AppError(404, "NOT_FOUND", "Public portfolio not found");
      }
      const full = await this.profileRepository.getFullProfile(settings.userId);
      if (!full) {
        throw new AppError(404, "NOT_FOUND", "Public portfolio not found");
      }
      return { portfolio: buildPublicPortfolioDTO(settings, full, slug) };
    }

    const redirect = await this.publicProfileRepository.findRedirectByOldSlug(slug);
    if (redirect && redirect.target.isPublished) {
      return { redirectTo: redirect.target.slug };
    }

    throw new AppError(404, "NOT_FOUND", "Public portfolio not found");
  }
}
