import type { GmailMessageLogDTO } from "./gmail.schema.js";
import type { JobDTO } from "./job.schema.js";
import type { OutreachAlternativeDTO } from "./outreach.schema.js";
import type { PublicPortfolioDTO } from "./publicProfile.schema.js";
import type { ReferralContactDTO } from "./referral.schema.js";

export interface DemoOutreachSampleDTO {
  id: string;
  channel: "email" | "linkedin";
  purposeLabel: string;
  company: string;
  role: string;
  recipientName?: string;
  recipientEmail?: string;
  alternatives: OutreachAlternativeDTO[];
}

export interface DemoGuestResponse {
  isDemo: true;
  label: string;
  profile: {
    name: string;
    headline: string;
    location: string;
    availability: string;
    summary: string;
    skills: string[];
  };
  metrics: {
    totalJobs: number;
    appliedCount: number;
    interviewCount: number;
    offerCount: number;
    referralsCount: number;
    emailsSentCount: number;
  };
  jobs: JobDTO[];
  referrals: ReferralContactDTO[];
  emailLogs: GmailMessageLogDTO[];
  portfolio: PublicPortfolioDTO;
  outreachSamples?: DemoOutreachSampleDTO[];
}
