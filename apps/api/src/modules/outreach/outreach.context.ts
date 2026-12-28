import type {
  GenerateOutreachRequest,
  OutreachAction,
  OutreachMode,
  OutreachPurpose,
  OutreachTone,
} from "@applyflow/shared";
import type {
  GmailRepository,
  JobEntity,
  JobsRepository,
  ProfileRepository,
  ReferralContactEntity,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import type { CareerContext, CareerContextLink } from "./outreach.types.js";

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trim()}…`;
}

export function resolvePurpose(input: GenerateOutreachRequest): OutreachPurpose {
  if (input.purpose) return input.purpose;
  return input.channel === "linkedin" ? "referral" : "startup_cold_email";
}

export function resolveMode(input: GenerateOutreachRequest, purpose: OutreachPurpose): OutreachMode {
  if (input.mode) return input.mode;
  if (input.channel === "linkedin") return "direct_referral";
  if (purpose === "startup_cold_email" || purpose === "founder_outreach") return "project_focused";
  return "standard";
}

export function resolveTone(input: GenerateOutreachRequest): OutreachTone {
  return input.tone ?? "professional_direct";
}

export function resolveAction(input: GenerateOutreachRequest): OutreachAction {
  return input.action ?? "generate";
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url?.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function retrieveUserOutreachEntities(
  userId: string,
  input: GenerateOutreachRequest,
  profileRepo: ProfileRepository,
  referralsRepo: ReferralsRepository,
  jobsRepo: JobsRepository,
  gmailRepo?: GmailRepository,
): Promise<{
  career: CareerContext;
  contact: ReferralContactEntity | null;
  job: JobEntity | null;
  companyName: string;
  roleTitle: string | null;
  previousContactDate?: string;
  missingProfileHints: string[];
}> {
  const fullProfile = await profileRepo.getFullProfile(userId);
  if (!fullProfile) {
    throw new AppError(404, "USER_NOT_FOUND", "User account was not found.");
  }

  let contact: ReferralContactEntity | null = null;
  if (input.contactId) {
    contact = await referralsRepo.findById(userId, input.contactId);
    if (!contact) {
      throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found.");
    }
  }

  let job: JobEntity | null = null;
  if (input.jobId) {
    job = await jobsRepo.findById(userId, input.jobId);
    if (!job) {
      throw new AppError(404, "JOB_NOT_FOUND", "Selected job not found.");
    }
  } else if (contact) {
    const matched = await jobsRepo.list(userId, {
      page: 1,
      limit: 5,
      search: contact.company,
      sort: "newest",
    });
    job =
      matched.jobs.find((j) => j.company.toLowerCase() === contact!.company.toLowerCase()) ?? null;
  }

  let previousContactDate: string | undefined = input.previousContactDate?.trim() || undefined;
  if (
    !previousContactDate &&
    gmailRepo?.listLogs &&
    (input.purpose === "follow_up_application" || input.purpose === "follow_up_assessment")
  ) {
    const logs = await gmailRepo.listLogs(userId, 20, job?.id);
    const sentMatch = logs.find((l) => {
      if (l.action !== "SENT") return false;
      if (job?.id && l.jobId === job.id) return true;
      if (contact?.email && l.recipientEmail.toLowerCase() === contact.email.toLowerCase()) {
        return true;
      }
      return false;
    });
    if (sentMatch) {
      previousContactDate = sentMatch.createdAt.toISOString().slice(0, 10);
    }
  }

  const companyName = (input.companyName?.trim() || job?.company || contact?.company || "").trim();
  const roleTitle = (input.roleTitle?.trim() || job?.role || "").trim() || null;

  const activeLinks = fullProfile.links.filter((l) => l.isActive && isSafeHttpUrl(l.url));
  const linkByCategory = (cat: string) => activeLinks.find((l) => l.category === cat)?.url;

  const introVideoMedia = fullProfile.media.find(
    (m) => m.type === "INTRO_VIDEO" && isSafeHttpUrl(m.mediaUrl),
  )?.mediaUrl;
  const walkthroughVideoMedia = fullProfile.media.find(
    (m) => m.type === "PROJECT_VIDEO" && isSafeHttpUrl(m.mediaUrl),
  )?.mediaUrl;

  const usedStandardUrls = new Set<string>();
  const assignFirst = (val?: string) => {
    if (val && isSafeHttpUrl(val)) {
      usedStandardUrls.add(val);
      return val;
    }
    return undefined;
  };

  const links: CareerContext["links"] = {
    resume: assignFirst(linkByCategory("RESUME")),
    portfolio: assignFirst(linkByCategory("PORTFOLIO")),
    github: assignFirst(linkByCategory("GITHUB")),
    linkedin: assignFirst(linkByCategory("LINKEDIN")),
    leetcode: assignFirst(linkByCategory("LEETCODE")),
    codeforces: assignFirst(linkByCategory("CODEFORCES")),
    geeksforgeeks: assignFirst(linkByCategory("GEEKSFORGEEKS")),
    website: assignFirst(linkByCategory("WEBSITE")),
    introVideo: assignFirst(linkByCategory("INTRO_VIDEO") ?? introVideoMedia),
    walkthroughVideo: assignFirst(linkByCategory("WALKTHROUGH_VIDEO") ?? walkthroughVideoMedia),
    custom: [],
  };

  const customCandidates: CareerContextLink[] = activeLinks
    .filter((l) => !usedStandardUrls.has(l.url))
    .map((l) => ({
      label: l.label,
      url: l.url,
      description: l.description,
      category: l.category,
    }));
  links.custom = customCandidates.slice(0, 6);

  const education = fullProfile.education.slice(0, 3).map((e) => ({
    institution: e.institution,
    degree: e.degree,
    fieldOfStudy: e.fieldOfStudy,
    startDate: e.startDate ? e.startDate.toISOString() : null,
    endDate: e.endDate ? e.endDate.toISOString() : null,
    description: e.description ? truncate(e.description, 180) : null,
  }));

  const experience = fullProfile.experience.slice(0, 5).map((e) => ({
    company: e.company,
    designation: e.designation,
    description: truncate(e.description, 320),
    startDate: e.startDate ? e.startDate.toISOString() : null,
    endDate: e.endDate ? e.endDate.toISOString() : null,
  }));

  const projects = fullProfile.projects.slice(0, 8).map((p) => ({
    name: p.name,
    description: truncate(p.description, 300),
    technologies: p.technologies.slice(0, 12),
    projectUrl: isSafeHttpUrl(p.projectUrl) ? p.projectUrl : null,
    githubUrl: isSafeHttpUrl(p.githubUrl) ? p.githubUrl : null,
  }));

  const skills = fullProfile.skills.map((s) => ({ name: s.name }));

  const allowedUrlSet = new Set<string>();
  for (const val of Object.values(links)) {
    if (typeof val === "string") allowedUrlSet.add(val);
  }
  for (const c of links.custom) allowedUrlSet.add(c.url);
  for (const p of projects) {
    if (p.githubUrl) allowedUrlSet.add(p.githubUrl);
    if (p.projectUrl) allowedUrlSet.add(p.projectUrl);
  }
  if (isSafeHttpUrl(job?.jobUrl)) allowedUrlSet.add(job!.jobUrl!);

  // Verified evidence corpus (used ONLY locally for unsupported-claim checking, NEVER sent raw to models)
  const verifiedCorpusText = [
    fullProfile.profile?.summary ?? "",
    skills.map((s) => s.name).join(" "),
    education
      .map((e) => `${e.institution} ${e.degree} ${e.fieldOfStudy} ${e.description ?? ""}`)
      .join(" "),
    experience.map((e) => `${e.company} ${e.designation} ${e.description}`).join(" "),
    projects.map((p) => `${p.name} ${p.description} ${p.technologies.join(" ")}`).join(" "),
    fullProfile.resume?.extractedText ?? "",
  ]
    .join(" ")
    .toLowerCase();

  const missingProfileHints: string[] = [];
  if (!fullProfile.profile?.summary?.trim()) {
    missingProfileHints.push(
      "Add a short professional summary in Career Profile for stronger personalization.",
    );
  }
  if (projects.length === 0 && experience.length === 0) {
    missingProfileHints.push(
      "Add projects or work experience so emails can highlight concrete engineering work.",
    );
  }
  if (!links.resume && !links.portfolio && !links.github) {
    missingProfileHints.push(
      "Add a Resume, Portfolio, or GitHub link in Career Profile → Professional Links.",
    );
  }
  if (!job?.description?.trim() && input.purpose !== "general") {
    missingProfileHints.push(
      "Add or select a job description to improve project and skill matching.",
    );
  }
  if (!fullProfile.resume) {
    missingProfileHints.push(
      "Upload your PDF resume in Career Profile to enrich verified profile context.",
    );
  }

  return {
    career: {
      candidate: {
        name: fullProfile.user.name,
        summary: fullProfile.profile?.summary ? truncate(fullProfile.profile.summary, 420) : undefined,
        preferredRoles: fullProfile.profile?.preferredRoles ?? [],
        availability: fullProfile.profile?.availability ?? undefined,
        location: fullProfile.profile?.location ?? undefined,
      },
      education,
      experience,
      skills,
      projects,
      links,
      verifiedCorpusText,
      allowedUrls: Array.from(allowedUrlSet),
    },
    contact,
    job,
    companyName,
    roleTitle,
    previousContactDate,
    missingProfileHints,
  };
}
