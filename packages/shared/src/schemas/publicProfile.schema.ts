import { z } from "zod";
import type { ProfessionalLinkCategory } from "./profile.schema.js";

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
  "health",
  "jobs",
  "login",
  "logout",
  "me",
  "mitra",
  "outreach",
  "preview",
  "privacy",
  "profile",
  "public-profile",
  "publish",
  "referrals",
  "register",
  "settings",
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
  contactEmail: z.boolean().default(false),
});

export type PublicVisibleSections = z.infer<typeof publicVisibleSectionsSchema>;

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
  contactEmail: false,
};

export const upsertPublicProfileSchema = z.object({
  slug: publicSlugSchema,
  allowIndexing: z.boolean().optional(),
  headline: z.string().trim().max(160).nullable().optional(),
  about: z.string().trim().max(4000).nullable().optional(),
  profileImage: optionalSafeUrlSchema,
  contactEmail: z
    .string()
    .trim()
    .email("Enter a valid public contact email")
    .max(255)
    .nullable()
    .optional(),
  showContactEmail: z.boolean().optional(),
  showAvailability: z.boolean().optional(),
  visibleSections: publicVisibleSectionsSchema.optional(),
  featuredProjectIds: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  hiddenProjectIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  visibleLinkIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
});

export type UpsertPublicProfileRequest = z.infer<typeof upsertPublicProfileSchema>;

export const publicSlugParamSchema = z.object({
  slug: z.string().trim().toLowerCase().min(1).max(64),
});

export interface PublicProfileSettingsDTO {
  slug: string;
  isPublished: boolean;
  allowIndexing: boolean;
  headline: string | null;
  about: string | null;
  profileImage: string | null;
  contactEmail: string | null;
  showContactEmail: boolean;
  showAvailability: boolean;
  visibleSections: PublicVisibleSections;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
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
  name: string | null;
  headline: string | null;
  about: string | null;
  profileImage: string | null;
  location: string | null;
  availability: string | null;
  contactEmail: string | null;
  skills: string[];
  experience: PublicPortfolioExperienceDTO[];
  education: PublicPortfolioEducationDTO[];
  projects: PublicPortfolioProjectDTO[];
  links: PublicPortfolioLinkDTO[];
  resumeLink: PublicPortfolioLinkDTO | null;
  videos: PublicPortfolioVideoDTO[];
}

export interface PublicProfileMeResponse {
  settings: PublicProfileSettingsDTO | null;
  suggestedSlug: string;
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
