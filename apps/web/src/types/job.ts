export type JobStatus =
  | "saved"
  | "ready_to_apply"
  | "applied"
  | "interview"
  | "offer"
  | "rejected"
  | "archived";

export type JobSource = "screenshot" | "pasted_jd" | "url";

export type WorkMode = "remote" | "hybrid" | "onsite";

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  salaryRange?: string;
  status: JobStatus;
  source: JobSource;
  url?: string;
  description: string;
  recruiterEmail?: string;
  followUpDue?: string;
  tags: string[];
  notes?: string;
  savedAt: string;
  updatedAt: string;
}

export interface CreateJobInput {
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  salaryRange?: string;
  status: JobStatus;
  source: JobSource;
  url?: string;
  description: string;
  recruiterEmail?: string;
  tags: string[];
  notes?: string;
}

export interface JobFilters {
  search: string;
  status: JobStatus | "all";
  workMode: WorkMode | "all";
}

export const JOB_STATUS_OPTIONS: ReadonlyArray<{ value: JobStatus; label: string }> = [
  { value: "saved", label: "Saved" },
  { value: "ready_to_apply", label: "Ready to Apply" },
  { value: "applied", label: "Applied" },
  { value: "interview", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "rejected", label: "Rejected" },
  { value: "archived", label: "Archived" },
];
