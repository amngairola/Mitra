export interface EducationItem {
  id: string;
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startYear: string;
  endYear: string;
  highlights?: string;
}

export interface ProjectItem {
  id: string;
  title: string;
  role: string;
  techStack: string;
  summary: string;
  url?: string;
}

export interface ExperienceItem {
  id: string;
  company: string;
  role: string;
  type: "internship" | "full_time" | "part_time" | "freelance";
  startDate: string;
  endDate: string;
  description: string;
}

export interface ProjectVideoLink {
  id: string;
  title: string;
  url: string;
}

export interface CareerProfile {
  fullName: string;
  email: string;
  headline: string;
  location: string;
  summary: string;
  skills: string[];
  education: EducationItem[];
  projects: ProjectItem[];
  experience: ExperienceItem[];
  resumeFileName: string | null;
  resumeUpdatedAt: string | null;
  introVideoUrl: string;
  projectVideoUrls: ProjectVideoLink[];
  updatedAt: string;
}
