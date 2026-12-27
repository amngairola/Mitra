export type ActivityType =
  | "job_saved"
  | "referral_added"
  | "draft_saved"
  | "email_sent"
  | "resume_uploaded";

export interface ActivityItem {
  id: string;
  type: ActivityType;
  title: string;
  description: string;
  entityName?: string;
  company?: string;
  createdAt: string;
  href?: string;
}

export const ACTIVITY_TYPE_OPTIONS: ReadonlyArray<{ value: ActivityType | "all"; label: string }> = [
  { value: "all", label: "All Activity" },
  { value: "job_saved", label: "Saved Jobs" },
  { value: "referral_added", label: "Referrals Added" },
  { value: "draft_saved", label: "Gmail Drafts" },
  { value: "email_sent", label: "Sent Emails" },
  { value: "resume_uploaded", label: "Resumes" },
];
