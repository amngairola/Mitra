import { gmailService } from "@/services/gmail.service";
import { jobsService } from "@/services/jobs.service";
import { profileService } from "@/services/profile.service";
import { referralsService } from "@/services/referrals.service";
import type { ActivityItem } from "@/types";

export const activityService = {
  async list(signal?: AbortSignal): Promise<ActivityItem[]> {
    const [jobsRes, referralsRes, gmailLogs, profile] = await Promise.all([
      jobsService.list({ page: 1, limit: 25, sort: "newest" }, signal),
      referralsService.list({ page: 1, limit: 25 }, signal),
      gmailService.listLogs(undefined, signal),
      profileService.get(signal),
    ]);

    const items: ActivityItem[] = [];

    for (const job of jobsRes.jobs) {
      items.push({
        id: `job-${job.id}`,
        type: "job_saved",
        title: `Saved ${job.role}`,
        description: `${job.company}${job.location ? ` · ${job.location}` : ""}`,
        entityName: job.role,
        company: job.company,
        createdAt: job.createdAt,
        href: `/jobs/${job.id}`,
      });
    }

    for (const contact of referralsRes.referrals) {
      items.push({
        id: `ref-${contact.id}`,
        type: "referral_added",
        title: `Added ${contact.name}`,
        description: contact.designation
          ? `${contact.designation} at ${contact.company}`
          : contact.company,
        entityName: contact.name,
        company: contact.company,
        createdAt: contact.createdAt,
        href: `/referrals/${contact.id}`,
      });
    }

    for (const log of gmailLogs) {
      items.push({
        id: `gmail-${log.id}`,
        type: log.action === "SENT" ? "email_sent" : "draft_saved",
        title: log.action === "SENT" ? `Sent email: ${log.subject}` : `Saved draft: ${log.subject}`,
        description: `To ${log.recipientEmail}`,
        entityName: log.subject,
        createdAt: log.createdAt,
        href: "/emails",
      });
    }

    if (profile.resume) {
      items.push({
        id: `resume-${profile.resume.id}`,
        type: "resume_uploaded",
        title: "Uploaded PDF resume",
        description: "Resume stored and parsed into your career profile.",
        createdAt: profile.resume.uploadedAt,
        href: "/profile",
      });
    }

    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  },
};
