import { z } from "zod";
import type { PlanTier } from "./auth.schema.js";
import type { ProfessionalLinkCategory } from "./profile.schema.js";

export const portfolioTemplateIdSchema = z.enum([
  "basic",
  "product-cards",
  "leaderboard",
  "carousel",
  "bento",
  "boutique",
  "editorial",
  "profile-card",
]);
export type PortfolioTemplateId = z.infer<typeof portfolioTemplateIdSchema>;

export const portfolioThemeSchema = z.enum(["navy", "obsidian", "paper", "slate"]);
export type PortfolioTheme = z.infer<typeof portfolioThemeSchema>;

export const portfolioAccentColorSchema = z.enum([
  "orange",
  "sky",
  "emerald",
  "violet",
  "rose",
  "neutral",
]);
export type PortfolioAccentColor = z.infer<typeof portfolioAccentColorSchema>;

export const portfolioFontFamilySchema = z.enum(["sans", "serif", "mono"]);
export type PortfolioFontFamily = z.infer<typeof portfolioFontFamilySchema>;

export interface PortfolioTemplateDefinition {
  id: PortfolioTemplateId;
  name: string;
  description: string;
  tier: PlanTier;
  bestFor: string;
}

export const PORTFOLIO_TEMPLATES: ReadonlyArray<PortfolioTemplateDefinition> = [
  {
    id: "basic",
    name: "Basic",
    description: "Minimal single-column developer portfolio with crisp typography.",
    tier: "FREE",
    bestFor: "Recruiters & mobile sharing",
  },
  {
    id: "profile-card",
    name: "Profile Card",
    description: "Personal branding identity card with key stats and icon link rows.",
    tier: "FREE",
    bestFor: "Digital business card",
  },
  {
    id: "product-cards",
    name: "Product Cards",
    description: "Project-first showcase grid with large previews and prominent CTAs.",
    tier: "PRO",
    bestFor: "Builders & product engineers",
  },
  {
    id: "leaderboard",
    name: "Leaderboard",
    description: "Achievement-focused index with milestones, metrics, and ranked work.",
    tier: "PRO",
    bestFor: "Impact & leadership roles",
  },
  {
    id: "carousel",
    name: "Carousel",
    description: "Interactive project storytelling spotlight with keyboard navigation.",
    tier: "PRO",
    bestFor: "Deep case-study walkthroughs",
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Magazine-inspired monograph layout with serif masthead and chapters.",
    tier: "PRO",
    bestFor: "Storytelling & design polish",
  },
  {
    id: "bento",
    name: "Bento",
    description: "Modern asymmetric widget grid balancing profile, work, and metrics.",
    tier: "BUSINESS",
    bestFor: "All-in-one executive view",
  },
  {
    id: "boutique",
    name: "Boutique",
    description: "Refined personal-brand studio with alternating feature bands.",
    tier: "BUSINESS",
    bestFor: "Consultants & founders",
  },
];

export const PORTFOLIO_THEMES: ReadonlyArray<{
  id: PortfolioTheme;
  label: string;
  swatch: string;
}> = [
  { id: "navy", label: "Deep Navy", swatch: "#0f1b3d" },
  { id: "obsidian", label: "Obsidian", swatch: "#09090b" },
  { id: "slate", label: "Slate", swatch: "#111c33" },
  { id: "paper", label: "Paper (Light)", swatch: "#fafafa" },
];

export const PORTFOLIO_ACCENT_COLORS: ReadonlyArray<{
  id: PortfolioAccentColor;
  label: string;
  swatch: string;
}> = [
  { id: "orange", label: "Amber Orange", swatch: "#f97316" },
  { id: "sky", label: "Sky Blue", swatch: "#0ea5e9" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
  { id: "neutral", label: "Monochrome", swatch: "#71717a" },
];

export const PORTFOLIO_FONTS: ReadonlyArray<{
  id: PortfolioFontFamily;
  label: string;
  sample: string;
}> = [
  { id: "sans", label: "Modern Sans", sample: "Aa" },
  { id: "serif", label: "Editorial Serif", sample: "Aa" },
  { id: "mono", label: "Technical Mono", sample: "Aa" },
];

const PLAN_RANK: Record<PlanTier, number> = {
  FREE: 0,
  PRO: 1,
  BUSINESS: 2,
};

export function canUsePortfolioTemplate(planTier: PlanTier, templateId: PortfolioTemplateId): boolean {
  const template = PORTFOLIO_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return false;
  return (PLAN_RANK[planTier] ?? 0) >= (PLAN_RANK[template.tier] ?? 0);
}

export const RESERVED_PUBLIC_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "auth",
  "activity",
  "backend",
  "check-slug",
  "dashboard",
  "emails",
  "guest",
  "health",
  "jobs",
  "login",
  "logout",
  "me",
  "mitra",
  "mitraa",
  "outreach",
  "preview",
  "privacy",
  "profile",
  "public-profile",
  "publish",
  "referrals",
  "register",
  "settings",
  "sync",
  "u",
  "unpublish",
]);

export const publicSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters")
  .max(48, "Username must be at most 48 characters")
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/,
    "Use only lowercase letters, numbers, and hyphens (cannot start or end with a hyphen)",
  )
  .refine((slug) => !slug.includes("--"), "Consecutive hyphens are not allowed")
  .refine((slug) => !RESERVED_PUBLIC_SLUGS.has(slug), "This username is reserved");

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }, "Enter a valid http:// or https:// URL")
  .refine((value) => value.length <= 1000, "URL must be at most 1000 characters")
  .nullable()
  .optional();

export const portfolioCertificationSchema = z.object({
  title: z.string().trim().min(1, "Certification title is required").max(160),
  issuer: z.string().trim().max(120).optional().default(""),
  date: z.string().trim().max(40).optional().default(""),
  url: optionalSafeUrlSchema,
});
export type PortfolioCertificationDTO = z.infer<typeof portfolioCertificationSchema>;

export const portfolioAchievementSchema = z.object({
  title: z.string().trim().min(1, "Achievement title is required").max(160),
  metric: z.string().trim().max(40).optional().default(""),
  description: z.string().trim().max(400).optional().default(""),
});
export type PortfolioAchievementDTO = z.infer<typeof portfolioAchievementSchema>;

export const publicVisibleSectionsSchema = z.object({
  profileImage: z.boolean().default(false),
  name: z.boolean().default(true),
  headline: z.boolean().default(true),
  about: z.boolean().default(false),
  location: z.boolean().default(false),
  skills: z.boolean().default(false),
  education: z.boolean().default(false),
  experience: z.boolean().default(false),
  projects: z.boolean().default(false),
  projectLinks: z.boolean().default(false),
  professionalLinks: z.boolean().default(false),
  resumeLink: z.boolean().default(false),
  introVideo: z.boolean().default(false),
  walkthroughVideos: z.boolean().default(false),
  certifications: z.boolean().default(false),
  achievements: z.boolean().default(false),
  contactEmail: z.boolean().default(false),
  contactPhone: z.boolean().default(false),
});

export type PublicVisibleSections = z.infer<typeof publicVisibleSectionsSchema>;

/**
 * Backend persistence defaults remain strictly opt-in for privacy:
 * private email, phone, and resume links are NEVER exposed automatically.
 */
export const DEFAULT_PUBLIC_VISIBLE_SECTIONS: PublicVisibleSections = {
  profileImage: false,
  name: true,
  headline: true,
  about: false,
  location: false,
  skills: false,
  education: false,
  experience: false,
  projects: false,
  projectLinks: false,
  professionalLinks: false,
  resumeLink: false,
  introVideo: false,
  walkthroughVideos: false,
  certifications: false,
  achievements: false,
  contactEmail: false,
  contactPhone: false,
};

export const portfolioOverridableFieldSchema = z.enum([
  "displayName",
  "headline",
  "about",
  "locationOverride",
  "availabilityOverride",
  "profileImage",
  "contactEmail",
  "publicPhone",
]);
export type PortfolioOverridableField = z.infer<typeof portfolioOverridableFieldSchema>;

export const upsertPublicProfileSchema = z.object({
  slug: publicSlugSchema,
  allowIndexing: z.boolean().optional(),
  templateId: portfolioTemplateIdSchema.optional(),
  theme: portfolioThemeSchema.optional(),
  accentColor: portfolioAccentColorSchema.optional(),
  fontFamily: portfolioFontFamilySchema.optional(),
  displayName: z.string().trim().max(120).nullable().optional(),
  headline: z.string().trim().max(160).nullable().optional(),
  about: z.string().trim().max(4000).nullable().optional(),
  locationOverride: z.string().trim().max(120).nullable().optional(),
  availabilityOverride: z.string().trim().max(80).nullable().optional(),
  profileImage: optionalSafeUrlSchema,
  contactEmail: z
    .string()
    .trim()
    .email("Enter a valid public contact email")
    .max(255)
    .nullable()
    .optional(),
  showContactEmail: z.boolean().optional(),
  publicPhone: z
    .string()
    .trim()
    .max(32, "Phone number is too long")
    .regex(/^[+()\-\s0-9]*$/, "Enter a valid phone number")
    .nullable()
    .optional(),
  showPhone: z.boolean().optional(),
  showAvailability: z.boolean().optional(),
  visibleSections: publicVisibleSectionsSchema.optional(),
  featuredProjectIds: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  hiddenProjectIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  visibleLinkIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  certifications: z.array(portfolioCertificationSchema).max(30).optional(),
  achievements: z.array(portfolioAchievementSchema).max(30).optional(),
  overriddenFields: z.array(portfolioOverridableFieldSchema).max(20).optional(),
});

export type UpsertPublicProfileRequest = z.input<typeof upsertPublicProfileSchema>;

export const publicSlugParamSchema = z.object({
  slug: z.string().trim().toLowerCase().min(1).max(64),
});

export interface PublicProfileSettingsDTO {
  slug: string;
  isPublished: boolean;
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
  visibleSections: PublicVisibleSections;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
  certifications: PortfolioCertificationDTO[];
  achievements: PortfolioAchievementDTO[];
  overriddenFields: PortfolioOverridableField[];
  lastSyncedAt: string | null;
  updatedAt: string;
}

export interface PublicPortfolioProjectDTO {
  name: string;
  description: string;
  technologies: string[];
  githubUrl: string | null;
  projectUrl: string | null;
  featured: boolean;
}

export interface PublicPortfolioExperienceDTO {
  company: string;
  designation: string;
  description: string;
  startDate: string | null;
  endDate: string | null;
}

export interface PublicPortfolioEducationDTO {
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

export interface PublicPortfolioLinkDTO {
  label: string;
  url: string;
  description: string | null;
  category: ProfessionalLinkCategory;
}

export interface PublicPortfolioVideoDTO {
  type: "INTRO_VIDEO" | "PROJECT_VIDEO";
  title: string;
  url: string;
}

/**
 * Strictly public portfolio representation.
 * Contains ZERO database IDs, ZERO userId, ZERO private account email,
 * ZERO raw resume PDF/text, and ZERO job/referral/Gmail information.
 */
export interface PublicPortfolioDTO {
  slug: string;
  allowIndexing: boolean;
  templateId: PortfolioTemplateId;
  theme: PortfolioTheme;
  accentColor: PortfolioAccentColor;
  fontFamily: PortfolioFontFamily;
  name: string | null;
  headline: string | null;
  about: string | null;
  profileImage: string | null;
  location: string | null;
  availability: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  skills: string[];
  experience: PublicPortfolioExperienceDTO[];
  education: PublicPortfolioEducationDTO[];
  projects: PublicPortfolioProjectDTO[];
  links: PublicPortfolioLinkDTO[];
  resumeLink: PublicPortfolioLinkDTO | null;
  videos: PublicPortfolioVideoDTO[];
  certifications: PortfolioCertificationDTO[];
  achievements: PortfolioAchievementDTO[];
}

export interface PortfolioSuggestedDraftDTO {
  slug: string;
  templateId: PortfolioTemplateId;
  theme: PortfolioTheme;
  accentColor: PortfolioAccentColor;
  fontFamily: PortfolioFontFamily;
  displayName: string;
  headline: string;
  about: string;
  locationOverride: string;
  availabilityOverride: string;
  showAvailability: boolean;
  visibleSections: PublicVisibleSections;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
}

export interface PortfolioCompletenessDTO {
  score: number;
  missingItems: string[];
  counts: {
    skills: number;
    projects: number;
    experience: number;
    education: number;
    links: number;
    videos: number;
  };
}

export interface PublicProfileSyncDiffDTO {
  addedProjects: number;
  addedSkills: number;
  addedExperience: number;
  addedEducation: number;
  addedLinks: number;
  removedProjectIds: number;
  removedLinkIds: number;
  preservedOverrides: PortfolioOverridableField[];
}

export interface PublicProfileSyncResponse {
  settings: PublicProfileSettingsDTO;
  diff: PublicProfileSyncDiffDTO;
  completeness: PortfolioCompletenessDTO;
}

export interface PublicProfileMeResponse {
  settings: PublicProfileSettingsDTO | null;
  suggestedSlug: string;
  suggestedDraft?: PortfolioSuggestedDraftDTO;
  completeness?: PortfolioCompletenessDTO;
  planTier?: PlanTier;
}

export interface PublicProfileCheckSlugResponse {
  slug: string;
  available: boolean;
  reason?: string;
}

export interface PublicProfileOwnerPreviewResponse {
  isPublished: boolean;
  settings: PublicProfileSettingsDTO | null;
  portfolio: PublicPortfolioDTO;
  hiddenSections: string[];
}
