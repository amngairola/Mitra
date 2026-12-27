import type { ExperienceEntity, ProfileRepository, ProjectEntity } from "../../repositories/contracts.js";
import type { ResumeStorage } from "../../utils/fileStorage.js";
import {
  extractPdfDocumentData,
  parseResumeText,
  type ParsedResumeData,
  type PdfLineLink,
} from "../../utils/resumeParser.js";

export interface ProfileRepairAmbiguousItem {
  id: string;
  reason: string;
}

export interface ProfileRepairReport {
  movedToProjects: number;
  repairedExperiences: number;
  updatedProjects: number;
  skippedAmbiguous: number;
  before: {
    experiences: number;
    projects: number;
  };
  after: {
    experiences: number;
    projects: number;
  };
  ambiguousExperiences: ProfileRepairAmbiguousItem[];
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normCompact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function formatYearMonth(date: Date | null): string | null {
  if (!date) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function isDateFragment(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2}$/i.test(
    trimmed,
  );
}

function hasEmploymentKeyword(exp: ExperienceEntity): boolean {
  return /\b(?:intern|internship|trainee|apprentice|co[\s-]?op|pvt\.?\s*ltd|ltd\.?|inc\.?|llc|llp|corp\.?|employed|full[\s-]?time)\b/i.test(
    `${exp.designation} ${exp.company}`,
  );
}

function extractSignificantTokens(text: string): string[] {
  const stopWords = new Set(["the", "and", "for", "with", "using", "from", "that", "this", "into"]);
  return Array.from(
    new Set(
      (text.toLowerCase().match(/[a-z0-9.#+]{3,}/g) ?? []).filter((token) => !stopWords.has(token)),
    ),
  );
}

function findMatchingParsedProject(
  exp: ExperienceEntity,
  parsedProjects: ParsedResumeData["projects"],
): ParsedResumeData["projects"][number] | null {
  if (hasEmploymentKeyword(exp)) {
    return null;
  }

  const expDesignationNorm = norm(exp.designation);
  const expCompanyNorm = norm(exp.company);
  const expDescNorm = norm(exp.description);
  const combinedExpText = `${exp.designation} ${exp.company} ${exp.description}`.toLowerCase();

  for (const proj of parsedProjects) {
    const projNameNorm = norm(proj.name);
    if (!projNameNorm || projNameNorm.length < 2) continue;

    // Require exact project-title match on designation (or explicit "ProjectName - " prefix in description)
    const titleMatches =
      expDesignationNorm === projNameNorm ||
      expDescNorm.startsWith(`${projNameNorm} -`) ||
      expDescNorm.startsWith(`${projNameNorm} –`) ||
      expDescNorm.startsWith(`${projNameNorm} |`);

    if (!titleMatches) continue;

    // Reject weak title-only matches: require resume evidence overlap in company/description/tech
    const projSubtitleLine = proj.description.split("\n")[0] ?? "";
    const evidenceTokens = extractSignificantTokens(
      `${projSubtitleLine} ${proj.technologies.join(" ")}`,
    );
    const matchedTokens = evidenceTokens.filter((token) => combinedExpText.includes(token));
    const hasSubtitleMatch =
      Boolean(expCompanyNorm) &&
      normCompact(proj.description).includes(normCompact(exp.company)) &&
      expCompanyNorm.length >= 6;
    const hasLinkMarker = /\b(?:github|live|demo)\s*\|\s*(?:github|live|demo)\b/i.test(
      exp.description,
    );

    if (hasSubtitleMatch || matchedTokens.length >= 2 || (matchedTokens.length >= 1 && hasLinkMarker)) {
      return proj;
    }
  }

  return null;
}

function findMatchingCorruptedExperience(
  exp: ExperienceEntity,
  parsedExperiences: ParsedResumeData["experience"],
): ParsedResumeData["experience"][number] | null {
  const expDesigCompact = normCompact(exp.designation);
  const expStartYm = formatYearMonth(exp.startDate);
  const expEndYm = formatYearMonth(exp.endDate);

  for (const parsed of parsedExperiences) {
    const parsedDesigCompact = normCompact(parsed.designation);
    const parsedStartYm = formatYearMonth(parsed.startDate);
    const parsedEndYm = formatYearMonth(parsed.endDate);

    const sameDates =
      Boolean(expStartYm && parsedStartYm && expStartYm === parsedStartYm) &&
      Boolean((!expEndYm && !parsedEndYm) || expEndYm === parsedEndYm);

    const desigMatches =
      expDesigCompact === parsedDesigCompact ||
      (parsedDesigCompact.length >= 8 && expDesigCompact.startsWith(parsedDesigCompact));

    if (!sameDates || !desigMatches) continue;

    const alreadyClean =
      norm(exp.company) === norm(parsed.company) &&
      norm(exp.designation) === norm(parsed.designation) &&
      exp.description.trim().length >= parsed.description.trim().length;

    if (alreadyClean) return null;

    const looksCorrupted =
      isDateFragment(exp.company) ||
      expDesigCompact !== parsedDesigCompact ||
      (exp.description.trim().length < 60 && parsed.description.trim().length > exp.description.trim().length);

    if (looksCorrupted) {
      return parsed;
    }
  }

  return null;
}

function mergeTechnologies(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((t) => norm(t)));
  const merged = [...existing];
  for (const tech of incoming) {
    const key = norm(tech);
    if (key && !seen.has(key)) {
      seen.add(key);
      merged.push(tech);
    }
  }
  return merged;
}

/**
 * Safely and idempotently repairs misclassified project rows that were saved as
 * Experience records by an older resume parser version, and repairs corrupted
 * Experience headers using evidence from the user's persisted Resume PDF/text.
 *
 * Strict guarantees:
 * - Scoped exclusively to `userId`.
 * - Never deletes an Experience row without strong resume evidence matching a parsed Project.
 * - Never deletes or alters ambiguous/manual Experience rows.
 * - Preserves existing GitHub/Live URLs and never creates duplicate Project rows.
 */
export async function repairUserProfileRecords(
  userId: string,
  repo: ProfileRepository,
  storage?: ResumeStorage,
): Promise<ProfileRepairReport> {
  const full = await repo.getFullProfile(userId);
  if (!full) {
    return {
      movedToProjects: 0,
      repairedExperiences: 0,
      updatedProjects: 0,
      skippedAmbiguous: 0,
      before: { experiences: 0, projects: 0 },
      after: { experiences: 0, projects: 0 },
      ambiguousExperiences: [],
    };
  }

  const before = {
    experiences: full.experience.length,
    projects: full.projects.length,
  };

  if (!full.resume || !full.resume.extractedText.trim()) {
    return {
      movedToProjects: 0,
      repairedExperiences: 0,
      updatedProjects: 0,
      skippedAmbiguous: 0,
      before,
      after: before,
      ambiguousExperiences: [],
    };
  }

  let extractedText = full.resume.extractedText;
  let lineLinks: PdfLineLink[] = [];

  if (storage?.readFile && full.resume.fileUrl) {
    const pdfBuffer = await storage.readFile(full.resume.fileUrl);
    if (pdfBuffer) {
      try {
        const pdfDoc = await extractPdfDocumentData(pdfBuffer);
        if (pdfDoc.text.trim()) {
          extractedText = pdfDoc.text;
        }
        lineLinks = pdfDoc.lineLinks;
      } catch {
        // Fallback safely to stored extractedText if the PDF bytes are unreadable.
      }
    }
  }

  const parsed = parseResumeText(extractedText, lineLinks);
  const projectsByKey = new Map<string, ProjectEntity>(
    full.projects.map((p) => [norm(p.name), p]),
  );

  let movedToProjects = 0;
  let repairedExperiences = 0;
  let updatedProjects = 0;
  const ambiguousExperiences: ProfileRepairAmbiguousItem[] = [];

  // 1. Backfill missing links/tech/description on existing Project records from resume evidence
  for (const parsedProj of parsed.projects) {
    const existingProj = projectsByKey.get(norm(parsedProj.name));
    if (!existingProj) continue;

    const nextGithub = existingProj.githubUrl ?? parsedProj.githubUrl;
    const nextProjectUrl = existingProj.projectUrl ?? parsedProj.projectUrl;
    const nextTech = mergeTechnologies(existingProj.technologies, parsedProj.technologies);

    const needsUpdate =
      nextGithub !== existingProj.githubUrl ||
      nextProjectUrl !== existingProj.projectUrl ||
      nextTech.length !== existingProj.technologies.length;

    if (needsUpdate) {
      const updated = await repo.updateProject(userId, existingProj.id, {
        githubUrl: nextGithub,
        projectUrl: nextProjectUrl,
        technologies: nextTech,
      });
      if (updated) {
        projectsByKey.set(norm(updated.name), updated);
        updatedProjects += 1;
      }
    }
  }

  // 2. Inspect each Experience row strictly against parsed resume evidence
  for (const exp of full.experience) {
    const matchedProject = findMatchingParsedProject(exp, parsed.projects);
    if (matchedProject) {
      const projKey = norm(matchedProject.name);
      const existingProj = projectsByKey.get(projKey);

      if (!existingProj) {
        const created = await repo.createProject(userId, {
          name: matchedProject.name,
          description: matchedProject.description,
          technologies: matchedProject.technologies,
          projectUrl: matchedProject.projectUrl,
          githubUrl: matchedProject.githubUrl,
        });
        projectsByKey.set(projKey, created);
      } else {
        const nextGithub = existingProj.githubUrl ?? matchedProject.githubUrl;
        const nextProjectUrl = existingProj.projectUrl ?? matchedProject.projectUrl;
        const nextTech = mergeTechnologies(existingProj.technologies, matchedProject.technologies);
        if (
          nextGithub !== existingProj.githubUrl ||
          nextProjectUrl !== existingProj.projectUrl ||
          nextTech.length !== existingProj.technologies.length
        ) {
          const updated = await repo.updateProject(userId, existingProj.id, {
            githubUrl: nextGithub,
            projectUrl: nextProjectUrl,
            technologies: nextTech,
          });
          if (updated) {
            projectsByKey.set(projKey, updated);
            updatedProjects += 1;
          }
        }
      }

      // Only delete the misclassified Experience row after the Project record is persisted.
      const deleted = await repo.deleteExperience(userId, exp.id);
      if (deleted) {
        movedToProjects += 1;
      }
      continue;
    }

    const corruptedExp = findMatchingCorruptedExperience(exp, parsed.experience);
    if (corruptedExp) {
      const updated = await repo.updateExperience(userId, exp.id, {
        company: corruptedExp.company,
        designation: corruptedExp.designation,
        description: corruptedExp.description,
        startDate: corruptedExp.startDate,
        endDate: corruptedExp.endDate,
      });
      if (updated) {
        repairedExperiences += 1;
      }
      continue;
    }

    // Leave unverified/ambiguous records completely untouched and flag only suspicious ones
    const matchesCleanExperience = parsed.experience.some(
      (p) => norm(p.company) === norm(exp.company) && norm(p.designation) === norm(exp.designation),
    );
    if (!matchesCleanExperience && isDateFragment(exp.company)) {
      ambiguousExperiences.push({
        id: exp.id,
        reason: "Unverified date-like company name did not strongly match a resume entry.",
      });
    }
  }

  const afterFull = await repo.getFullProfile(userId);
  return {
    movedToProjects,
    repairedExperiences,
    updatedProjects,
    skippedAmbiguous: ambiguousExperiences.length,
    before,
    after: {
      experiences: afterFull?.experience.length ?? 0,
      projects: afterFull?.projects.length ?? 0,
    },
    ambiguousExperiences,
  };
}
