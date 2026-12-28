import {
  canUsePortfolioTemplate,
  DEFAULT_PUBLIC_VISIBLE_SECTIONS,
  portfolioAccentColorSchema,
  portfolioAchievementSchema,
  portfolioCertificationSchema,
  portfolioFontFamilySchema,
  portfolioOverridableFieldSchema,
  portfolioTemplateIdSchema,
  portfolioThemeSchema,
  publicSlugSchema,
  publicVisibleSectionsSchema,
  RESERVED_PUBLIC_SLUGS,
  type PlanTier,
  type PortfolioAccentColor,
  type PortfolioAchievementDTO,
  type PortfolioCertificationDTO,
  type PortfolioCompletenessDTO,
  type PortfolioFontFamily,
  type PortfolioOverridableField,
  type PortfolioSuggestedDraftDTO,
  type PortfolioTemplateId,
  type PortfolioTheme,
  type PublicPortfolioDTO,
  type PublicPortfolioLinkDTO,
  type PublicPortfolioProjectDTO,
  type PublicPortfolioVideoDTO,
  type PublicProfileCheckSlugResponse,
  type PublicProfileMeResponse,
  type PublicProfileOwnerPreviewResponse,
  type PublicProfileSettingsDTO,
  type PublicProfileSyncDiffDTO,
  type PublicProfileSyncResponse,
  type PublicVisibleSections,
  type UpsertPublicProfileRequest,
} from "@applyflow/shared";
import type {
  ProfileRepository,
  PublicProfileEntity,
  PublicProfileRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";

interface NormalizedCareerSnapshot {
  capturedAt: string;
  name: string;
  headline: string;
  summary: string;
  location: string;
  availability: string;
  skillNames: string[];
  projectIds: string[];
  projectKeys: string[];
  experienceKeys: string[];
  educationKeys: string[];
  linkIds: string[];
}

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

function normalizeTemplateId(raw: unknown): PortfolioTemplateId {
  const parsed = portfolioTemplateIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : "basic";
}

function normalizeTheme(raw: unknown): PortfolioTheme {
  const parsed = portfolioThemeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "navy";
}

function normalizeAccentColor(raw: unknown): PortfolioAccentColor {
  const parsed = portfolioAccentColorSchema.safeParse(raw);
  return parsed.success ? parsed.data : "orange";
}

function normalizeFontFamily(raw: unknown): PortfolioFontFamily {
  const parsed = portfolioFontFamilySchema.safeParse(raw);
  return parsed.success ? parsed.data : "sans";
}

function normalizeCertifications(raw: unknown): PortfolioCertificationDTO[] {
  if (!Array.isArray(raw)) return [];
  const out: PortfolioCertificationDTO[] = [];
  for (const item of raw) {
    const parsed = portfolioCertificationSchema.safeParse(item);
    if (parsed.success) {
      out.push({
        ...parsed.data,
        url: getSafeHttpUrl(parsed.data.url) ?? null,
      });
    }
  }
  return out.slice(0, 30);
}

function normalizeAchievements(raw: unknown): PortfolioAchievementDTO[] {
  if (!Array.isArray(raw)) return [];
  const out: PortfolioAchievementDTO[] = [];
  for (const item of raw) {
    const parsed = portfolioAchievementSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out.slice(0, 30);
}

function normalizeOverriddenFields(raw: unknown): PortfolioOverridableField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PortfolioOverridableField>();
  for (const item of raw) {
    const parsed = portfolioOverridableFieldSchema.safeParse(item);
    if (parsed.success) seen.add(parsed.data);
  }
  return Array.from(seen);
}

function normalizeSnapshot(raw: unknown): NormalizedCareerSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const strArr = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    capturedAt: typeof r.capturedAt === "string" ? r.capturedAt : new Date().toISOString(),
    name: typeof r.name === "string" ? r.name : "",
    headline: typeof r.headline === "string" ? r.headline : "",
    summary: typeof r.summary === "string" ? r.summary : "",
    location: typeof r.location === "string" ? r.location : "",
    availability: typeof r.availability === "string" ? r.availability : "",
    skillNames: strArr(r.skillNames),
    projectIds: strArr(r.projectIds),
    projectKeys: strArr(r.projectKeys),
    experienceKeys: strArr(r.experienceKeys),
    educationKeys: strArr(r.educationKeys),
    linkIds: strArr(r.linkIds),
  };
}

function toSettingsDTO(entity: PublicProfileEntity): PublicProfileSettingsDTO {
  return {
    slug: entity.slug,
    isPublished: entity.isPublished,
    allowIndexing: entity.allowIndexing,
    templateId: normalizeTemplateId(entity.templateId),
    theme: normalizeTheme(entity.theme),
    accentColor: normalizeAccentColor(entity.accentColor),
    fontFamily: normalizeFontFamily(entity.fontFamily),
    displayName: entity.displayName ?? null,
    headline: entity.headline,
    about: entity.about,
    locationOverride: entity.locationOverride ?? null,
    availabilityOverride: entity.availabilityOverride ?? null,
    profileImage: entity.profileImage,
    contactEmail: entity.contactEmail,
    showContactEmail: entity.showContactEmail,
    publicPhone: entity.publicPhone ?? null,
    showPhone: entity.showPhone ?? false,
    showAvailability: entity.showAvailability,
    visibleSections: normalizeVisibleSections(entity.visibleSections),
    featuredProjectIds: entity.featuredProjectIds,
    hiddenProjectIds: entity.hiddenProjectIds,
    visibleLinkIds: entity.visibleLinkIds,
    certifications: normalizeCertifications(entity.certifications),
    achievements: normalizeAchievements(entity.achievements),
    overriddenFields: normalizeOverriddenFields(entity.overriddenFields),
    lastSyncedAt: entity.lastSyncedAt ? entity.lastSyncedAt.toISOString() : null,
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
  { key: "certifications", label: "Certifications" },
  { key: "achievements", label: "Achievements" },
  { key: "contactEmail", label: "Contact email" },
  { key: "contactPhone", label: "Contact phone" },
];

type OwnerFullProfile = NonNullable<Awaited<ReturnType<ProfileRepository["getFullProfile"]>>>;

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function deriveHeadlineFromCareer(full: OwnerFullProfile): string {
  const roles = (full.profile?.preferredRoles ?? []).map((r) => r.trim()).filter(Boolean);
  if (roles.length > 0) {
    return roles.slice(0, 2).join(" | ").slice(0, 160);
  }
  const latestExp = [...full.experience].sort(
    (a, b) => (b.startDate?.getTime() ?? 0) - (a.startDate?.getTime() ?? 0),
  )[0];
  if (latestExp?.designation?.trim()) {
    return latestExp.designation.trim().slice(0, 160);
  }
  if (full.projects.length > 0) {
    return "Software Engineer";
  }
  return "";
}

function buildCareerSnapshot(full: OwnerFullProfile): NormalizedCareerSnapshot {
  const skillNames = dedupeStrings(full.skills.map((s) => s.name));
  const uniqueProjects = Array.from(
    new Map(full.projects.map((p) => [p.name.trim().toLowerCase(), p])).values(),
  );
  const experienceKeys = Array.from(
    new Set(
      full.experience.map(
        (e) => `${e.company.trim().toLowerCase()}::${e.designation.trim().toLowerCase()}`,
      ),
    ),
  );
  const educationKeys = Array.from(
    new Set(
      full.education.map(
        (e) => `${e.institution.trim().toLowerCase()}::${e.degree.trim().toLowerCase()}`,
      ),
    ),
  );
  const activeSafeLinks = full.links.filter((l) => l.isActive && Boolean(getSafeHttpUrl(l.url)));

  return {
    capturedAt: new Date().toISOString(),
    name: full.user.name.trim(),
    headline: deriveHeadlineFromCareer(full),
    summary: full.profile?.summary?.trim() ?? "",
    location: full.profile?.location?.trim() ?? "",
    availability: full.profile?.availability?.trim() ?? "",
    skillNames,
    projectIds: uniqueProjects.map((p) => p.id),
    projectKeys: uniqueProjects.map((p) => p.name.trim().toLowerCase()),
    experienceKeys,
    educationKeys,
    linkIds: activeSafeLinks.map((l) => l.id),
  };
}

function computeCompleteness(full: OwnerFullProfile): PortfolioCompletenessDTO {
  const activeLinks = full.links.filter((l) => l.isActive && Boolean(getSafeHttpUrl(l.url)));
  const counts = {
    skills: dedupeStrings(full.skills.map((s) => s.name)).length,
    projects: full.projects.length,
    experience: full.experience.length,
    education: full.education.length,
    links: activeLinks.length,
    videos: full.media.length,
  };

  const checks: Array<{ ok: boolean; weight: number; missing?: string }> = [
    { ok: Boolean(full.user.name.trim()), weight: 10 },
    {
      ok: Boolean(full.profile?.summary?.trim()),
      weight: 20,
      missing: "Add a short professional summary in Career Profile.",
    },
    {
      ok: counts.projects > 0,
      weight: 25,
      missing: "Add at least one project with a description and links.",
    },
    {
      ok: counts.skills > 0,
      weight: 15,
      missing: "Add your core technical skills.",
    },
    {
      ok: counts.experience > 0 || counts.education > 0,
      weight: 15,
      missing: "Add work experience or education details.",
    },
    {
      ok: counts.links > 0,
      weight: 15,
      missing: "Add GitHub, LinkedIn, or portfolio links in Professional Links.",
    },
  ];

  const score = checks.reduce((sum, item) => sum + (item.ok ? item.weight : 0), 0);
  const missingItems = checks
    .filter((item) => !item.ok && item.missing)
    .map((item) => item.missing!);

  return { score, missingItems, counts };
}

/**
 * Generates an initial auto-populated draft from the authenticated user's Career Profile.
 * Strictly NEVER auto-exposes private account email, phone, or resume PDF links.
 */
function buildSuggestedDraft(full: OwnerFullProfile, slug: string): PortfolioSuggestedDraftDTO {
  const derivedHeadline = deriveHeadlineFromCareer(full);
  const summary = full.profile?.summary?.trim() ?? "";
  const location = full.profile?.location?.trim() ?? "";
  const availability = full.profile?.availability?.trim() ?? "";

  const nonResumeActiveLinks = full.links.filter(
    (l) =>
      l.isActive &&
      l.category !== "RESUME" &&
      l.category !== "INTRO_VIDEO" &&
      l.category !== "WALKTHROUGH_VIDEO" &&
      Boolean(getSafeHttpUrl(l.url)),
  );
  const hasIntroVideo =
    full.media.some((m) => m.type === "INTRO_VIDEO" && Boolean(getSafeHttpUrl(m.mediaUrl))) ||
    full.links.some((l) => l.isActive && l.category === "INTRO_VIDEO" && Boolean(getSafeHttpUrl(l.url)));
  const hasWalkthroughVideo =
    full.media.some((m) => m.type === "PROJECT_VIDEO" && Boolean(getSafeHttpUrl(m.mediaUrl))) ||
    full.links.some(
      (l) => l.isActive && l.category === "WALKTHROUGH_VIDEO" && Boolean(getSafeHttpUrl(l.url)),
    );

  // Pick up to 2 strongest projects (prefer projects with live demo or GitHub URL)
  const featuredProjectIds = [...full.projects]
    .sort((a, b) => {
      const aScore = (a.projectUrl ? 2 : 0) + (a.githubUrl ? 1 : 0);
      const bScore = (b.projectUrl ? 2 : 0) + (b.githubUrl ? 1 : 0);
      return bScore - aScore;
    })
    .slice(0, 2)
    .map((p) => p.id);

  return {
    slug,
    templateId: "basic",
    theme: "navy",
    accentColor: "orange",
    fontFamily: "sans",
    displayName: full.user.name.trim(),
    headline: derivedHeadline,
    about: summary,
    locationOverride: location,
    availabilityOverride: availability,
    showAvailability: Boolean(availability),
    visibleSections: {
      profileImage: false,
      name: true,
      headline: true,
      about: Boolean(summary),
      location: Boolean(location),
      skills: full.skills.length > 0,
      education: full.education.length > 0,
      experience: full.experience.length > 0,
      projects: full.projects.length > 0,
      projectLinks: full.projects.some((p) => Boolean(p.githubUrl || p.projectUrl)),
      professionalLinks: nonResumeActiveLinks.length > 0,
      resumeLink: false, // Strictly opt-in
      introVideo: hasIntroVideo,
      walkthroughVideos: hasWalkthroughVideo,
      certifications: false,
      achievements: false,
      contactEmail: false, // Strictly opt-in (never auto-exposes User.email)
      contactPhone: false, // Strictly opt-in
    },
    featuredProjectIds,
    hiddenProjectIds: [],
    visibleLinkIds: nonResumeActiveLinks.map((l) => l.id),
  };
}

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
  const safeContactPhone =
    settings?.showPhone && visible.contactPhone && settings.publicPhone?.trim()
      ? settings.publicPhone.trim()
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

  const seenLinkUrls = new Set<string>();
  const links: PublicPortfolioLinkDTO[] = visible.professionalLinks
    ? activeVisibleLinks
        .filter(
          (link) =>
            link.category !== "RESUME" &&
            link.category !== "INTRO_VIDEO" &&
            link.category !== "WALKTHROUGH_VIDEO",
        )
        .reduce<PublicPortfolioLinkDTO[]>((acc, link) => {
          const safeUrl = getSafeHttpUrl(link.url);
          if (!safeUrl || seenLinkUrls.has(safeUrl.toLowerCase())) return acc;
          seenLinkUrls.add(safeUrl.toLowerCase());
          acc.push({
            label: link.label,
            url: safeUrl,
            description: link.description,
            category: link.category,
          });
          return acc;
        }, [])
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
    const seenProjectNames = new Set<string>();
    const visibleProjects = full.projects.filter((project) => {
      if (hiddenProjectSet.has(project.id)) return false;
      const key = project.name.trim().toLowerCase();
      if (seenProjectNames.has(key)) return false;
      seenProjectNames.add(key);
      return true;
    });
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
      technologies: dedupeStrings(project.technologies),
      githubUrl: visible.projectLinks ? getSafeHttpUrl(project.githubUrl) : null,
      projectUrl: visible.projectLinks ? getSafeHttpUrl(project.projectUrl) : null,
      featured: featuredSet.has(project.id),
    }));
  }

  const seenExp = new Set<string>();
  const experience = visible.experience
    ? full.experience.reduce<PublicPortfolioDTO["experience"]>((acc, exp) => {
        const key = `${exp.company.trim().toLowerCase()}::${exp.designation.trim().toLowerCase()}`;
        if (seenExp.has(key)) return acc;
        seenExp.add(key);
        acc.push({
          company: exp.company,
          designation: exp.designation,
          description: exp.description,
          startDate: exp.startDate ? exp.startDate.toISOString() : null,
          endDate: exp.endDate ? exp.endDate.toISOString() : null,
        });
        return acc;
      }, [])
    : [];

  const seenEdu = new Set<string>();
  const education = visible.education
    ? full.education.reduce<PublicPortfolioDTO["education"]>((acc, edu) => {
        const key = `${edu.institution.trim().toLowerCase()}::${edu.degree.trim().toLowerCase()}`;
        if (seenEdu.has(key)) return acc;
        seenEdu.add(key);
        acc.push({
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy,
          startDate: edu.startDate ? edu.startDate.toISOString() : null,
          endDate: edu.endDate ? edu.endDate.toISOString() : null,
          description: edu.description,
        });
        return acc;
      }, [])
    : [];

  return {
    slug: settings?.slug ?? fallbackSlug,
    allowIndexing: settings?.allowIndexing ?? true,
    templateId: normalizeTemplateId(settings?.templateId),
    theme: normalizeTheme(settings?.theme),
    accentColor: normalizeAccentColor(settings?.accentColor),
    fontFamily: normalizeFontFamily(settings?.fontFamily),
    name: visible.name ? settings?.displayName?.trim() || full.user.name : null,
    headline: visible.headline ? settings?.headline?.trim() || null : null,
    about: visible.about ? settings?.about?.trim() || full.profile?.summary?.trim() || null : null,
    profileImage: safeProfileImage,
    location: visible.location
      ? settings?.locationOverride?.trim() || full.profile?.location?.trim() || null
      : null,
    availability: settings?.showAvailability
      ? settings?.availabilityOverride?.trim() || full.profile?.availability?.trim() || null
      : null,
    contactEmail: safeContactEmail,
    contactPhone: safeContactPhone,
    skills: visible.skills ? dedupeStrings(full.skills.map((skill) => skill.name)) : [],
    experience,
    education,
    projects,
    links,
    resumeLink,
    videos,
    certifications: visible.certifications ? normalizeCertifications(settings?.certifications) : [],
    achievements: visible.achievements ? normalizeAchievements(settings?.achievements) : [],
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
      suggestedDraft: buildSuggestedDraft(full, suggestedSlug),
      completeness: computeCompleteness(full),
      planTier: (full.user.planTier ?? "FREE") as PlanTier,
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
    if (redirect && redirect.target.userId !== currentUserId) {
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

    const planTier = (full.user.planTier ?? "FREE") as PlanTier;
    const requestedTemplateId: PortfolioTemplateId = input.templateId
      ? normalizeTemplateId(input.templateId)
      : normalizeTemplateId(existing?.templateId);

    if (!canUsePortfolioTemplate(planTier, requestedTemplateId)) {
      throw new AppError(
        403,
        "TEMPLATE_UPGRADE_REQUIRED",
        "This template requires an upgraded plan. Switch to a Free template to save.",
      );
    }

    // Track manual overrides automatically when the user supplies a custom non-empty value
    const overrideSet = new Set<PortfolioOverridableField>(
      input.overriddenFields
        ? normalizeOverriddenFields(input.overriddenFields)
        : normalizeOverriddenFields(existing?.overriddenFields),
    );
    if (!input.overriddenFields) {
      if (input.displayName !== undefined && input.displayName?.trim()) overrideSet.add("displayName");
      if (input.headline !== undefined && input.headline?.trim()) overrideSet.add("headline");
      if (input.about !== undefined && input.about?.trim()) overrideSet.add("about");
      if (input.locationOverride !== undefined && input.locationOverride?.trim()) {
        overrideSet.add("locationOverride");
      }
      if (input.availabilityOverride !== undefined && input.availabilityOverride?.trim()) {
        overrideSet.add("availabilityOverride");
      }
      if (input.profileImage !== undefined && input.profileImage?.trim()) {
        overrideSet.add("profileImage");
      }
      if (input.contactEmail !== undefined && input.contactEmail?.trim()) {
        overrideSet.add("contactEmail");
      }
      if (input.publicPhone !== undefined && input.publicPhone?.trim()) {
        overrideSet.add("publicPhone");
      }
    }

    const nextShowContactEmail = input.showContactEmail ?? existing?.showContactEmail ?? false;
    const nextShowPhone = input.showPhone ?? existing?.showPhone ?? false;
    const snapshot = existing?.careerSnapshot ?? buildCareerSnapshot(full);
    const lastSyncedAt = existing?.lastSyncedAt ?? new Date();

    const saved = await this.publicProfileRepository.upsert(
      userId,
      {
        slug: availability.slug,
        allowIndexing: input.allowIndexing ?? existing?.allowIndexing ?? true,
        templateId: requestedTemplateId,
        theme: input.theme ? normalizeTheme(input.theme) : normalizeTheme(existing?.theme),
        accentColor: input.accentColor
          ? normalizeAccentColor(input.accentColor)
          : normalizeAccentColor(existing?.accentColor),
        fontFamily: input.fontFamily
          ? normalizeFontFamily(input.fontFamily)
          : normalizeFontFamily(existing?.fontFamily),
        displayName:
          input.displayName !== undefined
            ? input.displayName?.trim() || null
            : (existing?.displayName ?? null),
        headline:
          input.headline !== undefined
            ? input.headline?.trim() || null
            : (existing?.headline ?? null),
        about:
          input.about !== undefined ? input.about?.trim() || null : (existing?.about ?? null),
        locationOverride:
          input.locationOverride !== undefined
            ? input.locationOverride?.trim() || null
            : (existing?.locationOverride ?? null),
        availabilityOverride:
          input.availabilityOverride !== undefined
            ? input.availabilityOverride?.trim() || null
            : (existing?.availabilityOverride ?? null),
        profileImage:
          input.profileImage !== undefined
            ? getSafeHttpUrl(input.profileImage)
            : (existing?.profileImage ?? null),
        contactEmail:
          input.contactEmail !== undefined
            ? input.contactEmail?.trim() || null
            : (existing?.contactEmail ?? null),
        showContactEmail: nextShowContactEmail,
        publicPhone:
          input.publicPhone !== undefined
            ? input.publicPhone?.trim() || null
            : (existing?.publicPhone ?? null),
        showPhone: nextShowPhone,
        showAvailability: input.showAvailability ?? existing?.showAvailability ?? false,
        visibleSections,
        featuredProjectIds,
        hiddenProjectIds,
        visibleLinkIds,
        certifications:
          input.certifications !== undefined
            ? normalizeCertifications(input.certifications)
            : normalizeCertifications(existing?.certifications),
        achievements:
          input.achievements !== undefined
            ? normalizeAchievements(input.achievements)
            : normalizeAchievements(existing?.achievements),
        careerSnapshot: snapshot,
        overriddenFields: Array.from(overrideSet),
        lastSyncedAt,
      },
      previousSlugToRedirect,
    );

    return toSettingsDTO(saved);
  }

  /**
   * Explicitly refreshes the PublicProfile's Career Profile snapshot without overwriting
   * any field the user has manually edited (`overriddenFields`) or exposing private contact/resume data.
   */
  async syncFromCareerProfile(userId: string): Promise<PublicProfileSyncResponse> {
    const [existing, full] = await Promise.all([
      this.publicProfileRepository.findByUserId(userId),
      this.profileRepository.getFullProfile(userId),
    ]);
    if (!full) {
      throw new AppError(404, "NOT_FOUND", "User account not found");
    }

    const nextSnapshot = buildCareerSnapshot(full);
    const prevSnapshot = normalizeSnapshot(existing?.careerSnapshot);
    const now = new Date();

    const countAdded = (prevList: string[], nextList: string[]) => {
      const prevSet = new Set(prevList.map((x) => x.toLowerCase()));
      return nextList.filter((x) => !prevSet.has(x.toLowerCase())).length;
    };

    if (!existing) {
      const suggestedSlug = await this.suggestUniqueSlug(userId, full.user.name);
      const draft = buildSuggestedDraft(full, suggestedSlug);
      const created = await this.publicProfileRepository.upsert(
        userId,
        {
          slug: draft.slug,
          allowIndexing: true,
          templateId: draft.templateId,
          theme: draft.theme,
          accentColor: draft.accentColor,
          fontFamily: draft.fontFamily,
          displayName: null,
          headline: draft.headline || null,
          about: draft.about || null,
          locationOverride: null,
          availabilityOverride: null,
          profileImage: null,
          contactEmail: null,
          showContactEmail: false,
          publicPhone: null,
          showPhone: false,
          showAvailability: draft.showAvailability,
          visibleSections: draft.visibleSections,
          featuredProjectIds: draft.featuredProjectIds,
          hiddenProjectIds: [],
          visibleLinkIds: draft.visibleLinkIds,
          certifications: [],
          achievements: [],
          careerSnapshot: nextSnapshot,
          overriddenFields: [],
          lastSyncedAt: now,
        },
        null,
      );

      return {
        settings: toSettingsDTO(created),
        diff: {
          addedProjects: nextSnapshot.projectKeys.length,
          addedSkills: nextSnapshot.skillNames.length,
          addedExperience: nextSnapshot.experienceKeys.length,
          addedEducation: nextSnapshot.educationKeys.length,
          addedLinks: draft.visibleLinkIds.length,
          removedProjectIds: 0,
          removedLinkIds: 0,
          preservedOverrides: [],
        },
        completeness: computeCompleteness(full),
      };
    }

    const overrides = new Set<PortfolioOverridableField>(
      normalizeOverriddenFields(existing.overriddenFields),
    );
    const ownedProjectIds = new Set(full.projects.map((p) => p.id));
    const ownedLinkIds = new Set(
      full.links.filter((l) => l.isActive && Boolean(getSafeHttpUrl(l.url))).map((l) => l.id),
    );

    const prevHidden = existing.hiddenProjectIds;
    const prevFeatured = existing.featuredProjectIds;
    const prevVisibleLinks = existing.visibleLinkIds;

    const hiddenProjectIds = prevHidden.filter((pid) => ownedProjectIds.has(pid));
    const featuredProjectIds = prevFeatured.filter(
      (pid) => ownedProjectIds.has(pid) && !hiddenProjectIds.includes(pid),
    );
    const visibleLinkIds = prevVisibleLinks.filter((lid) => ownedLinkIds.has(lid));

    const removedProjectIds =
      prevHidden.length - hiddenProjectIds.length + (prevFeatured.length - featuredProjectIds.length);
    const removedLinkIds = prevVisibleLinks.length - visibleLinkIds.length;

    const saved = await this.publicProfileRepository.upsert(
      userId,
      {
        slug: existing.slug,
        allowIndexing: existing.allowIndexing,
        templateId: normalizeTemplateId(existing.templateId),
        theme: normalizeTheme(existing.theme),
        accentColor: normalizeAccentColor(existing.accentColor),
        fontFamily: normalizeFontFamily(existing.fontFamily),
        displayName: overrides.has("displayName") ? (existing.displayName ?? null) : null,
        headline: overrides.has("headline")
          ? existing.headline
          : nextSnapshot.headline || existing.headline || null,
        about: overrides.has("about")
          ? existing.about
          : nextSnapshot.summary || existing.about || null,
        locationOverride: overrides.has("locationOverride")
          ? (existing.locationOverride ?? null)
          : null,
        availabilityOverride: overrides.has("availabilityOverride")
          ? (existing.availabilityOverride ?? null)
          : null,
        profileImage: existing.profileImage,
        contactEmail: existing.contactEmail,
        showContactEmail: existing.showContactEmail,
        publicPhone: existing.publicPhone ?? null,
        showPhone: existing.showPhone ?? false,
        showAvailability: existing.showAvailability,
        visibleSections: normalizeVisibleSections(existing.visibleSections),
        featuredProjectIds,
        hiddenProjectIds,
        visibleLinkIds,
        certifications: normalizeCertifications(existing.certifications),
        achievements: normalizeAchievements(existing.achievements),
        careerSnapshot: nextSnapshot,
        overriddenFields: Array.from(overrides),
        lastSyncedAt: now,
      },
      null,
    );

    const diff: PublicProfileSyncDiffDTO = {
      addedProjects: countAdded(prevSnapshot?.projectKeys ?? [], nextSnapshot.projectKeys),
      addedSkills: countAdded(prevSnapshot?.skillNames ?? [], nextSnapshot.skillNames),
      addedExperience: countAdded(prevSnapshot?.experienceKeys ?? [], nextSnapshot.experienceKeys),
      addedEducation: countAdded(prevSnapshot?.educationKeys ?? [], nextSnapshot.educationKeys),
      addedLinks: countAdded(prevSnapshot?.linkIds ?? [], nextSnapshot.linkIds),
      removedProjectIds,
      removedLinkIds,
      preservedOverrides: Array.from(overrides),
    };

    return {
      settings: toSettingsDTO(saved),
      diff,
      completeness: computeCompleteness(full),
    };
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
