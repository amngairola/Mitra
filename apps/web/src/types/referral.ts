export type ReferralSource = "screenshot" | "pasted_text" | "manual";

export type ReferralStatus = "new" | "reached_out" | "replied" | "referred" | "follow_up";

export interface ReferralContact {
  id: string;
  name: string;
  company: string;
  designation: string;
  email: string;
  linkedinUrl: string;
  notes: string;
  source: ReferralSource;
  status: ReferralStatus;
  relatedJobId?: string;
  addedAt: string;
  lastContactedAt?: string;
}

export interface CreateReferralInput {
  name: string;
  company: string;
  designation: string;
  email: string;
  linkedinUrl: string;
  notes: string;
  source: ReferralSource;
  status?: ReferralStatus;
  relatedJobId?: string;
}

export const REFERRAL_STATUS_OPTIONS: ReadonlyArray<{ value: ReferralStatus; label: string }> = [
  { value: "new", label: "New Contact" },
  { value: "reached_out", label: "Reached Out" },
  { value: "replied", label: "Replied" },
  { value: "referred", label: "Referred" },
  { value: "follow_up", label: "Follow-up Needed" },
];
