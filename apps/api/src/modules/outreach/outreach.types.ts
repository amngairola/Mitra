import type {
  EducationDTO,
  ExperienceDTO,
  OutreachAction,
  OutreachAnalysisDTO,
  OutreachChannel,
  OutreachMode,
  OutreachPurpose,
  OutreachRelevanceItemDTO,
  OutreachSelectedLinkDTO,
  OutreachTone,
  ProfessionalLinkDTO,
  ProjectDTO,
  SkillDTO,
} from "@applyflow/shared";

export type CareerContextLink = Pick<
  ProfessionalLinkDTO,
  "label" | "url" | "description" | "category"
>;

export interface CareerContext {
  candidate: {
    name: string;
    summary?: string;
    preferredRoles: string[];
    availability?: string;
    location?: string;
  };
  education: Array<
    Pick<
      EducationDTO,
      "institution" | "degree" | "fieldOfStudy" | "startDate" | "endDate" | "description"
    >
  >;
  experience: Array<
    Pick<ExperienceDTO, "company" | "designation" | "description" | "startDate" | "endDate">
  >;
  skills: Array<Pick<SkillDTO, "name">>;
  projects: Array<
    Pick<ProjectDTO, "name" | "description" | "technologies" | "projectUrl" | "githubUrl">
  >;
  links: {
    resume?: string;
    portfolio?: string;
    github?: string;
    linkedin?: string;
    leetcode?: string;
    codeforces?: string;
    geeksforgeeks?: string;
    website?: string;
    introVideo?: string;
    walkthroughVideo?: string;
    custom: CareerContextLink[];
  };
  /** Safe lowercase token corpus derived exclusively from verified DB/resume evidence (never sent verbatim). */
  verifiedCorpusText: string;
  /** Exact URLs verified to belong to this user or the selected job. */
  allowedUrls: string[];
}

export interface OutreachContext {
  channel: OutreachChannel;
  purpose: OutreachPurpose;
  mode: OutreachMode;
  tone: OutreachTone;
  action: OutreachAction;
  career: CareerContext;
  company: {
    name: string;
    description?: string;
    website?: string;
    stage?: string;
  };
  job?: {
    title: string;
    description?: string;
    url?: string;
    requirements: string[];
  };
  recipient?: {
    name?: string;
    designation?: string;
    relationship?: string;
  };
  rankedProjects: CareerContext["projects"];
  rankedExperience: CareerContext["experience"];
  rankedSkills: string[];
  relevanceMap: OutreachRelevanceItemDTO[];
  analysis: OutreachAnalysisDTO;
  selectedLinks: OutreachSelectedLinkDTO[];
  missingProfileHints: string[];
  previousContactDate?: string;
  existingSubject?: string;
  existingBody?: string;
  customInstructions?: string;
}
