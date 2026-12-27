import type { EmailTone } from "@/types";

export interface OutreachContactSummary {
  name: string;
  company: string;
  designation?: string | null;
}

export function buildApplicationEmailTemplate(params: {
  tone: EmailTone;
  company: string;
  jobTitle: string;
  candidateName: string;
}): { subject: string; body: string } {
  const company = params.company.trim() || "your team";
  const jobTitle = params.jobTitle.trim() || "the open role";
  const name = params.candidateName.trim() || "Applicant";

  if (params.tone === "concise") {
    return {
      subject: `Application: ${jobTitle} — ${name}`,
      body: `Hi ${company} hiring team,\n\nI am writing to apply for the ${jobTitle} position. My background and projects align closely with the requirements for this role.\n\nI would welcome the opportunity to discuss how I can contribute to ${company}.\n\nBest,\n${name}`,
    };
  }

  if (params.tone === "friendly") {
    return {
      subject: `Application for ${jobTitle} at ${company}`,
      body: `Hi ${company} team,\n\nI was excited to see the ${jobTitle} opening at ${company}. I would love to share my background and discuss how my skills align with what your team is building.\n\nThank you for your time and consideration!\n\nWarm regards,\n${name}`,
    };
  }

  return {
    subject: `Application for ${jobTitle} — ${name}`,
    body: `Dear Hiring Team,\n\nI am writing to express my interest in the ${jobTitle} position at ${company}. Please find my background and relevant experience attached for your consideration.\n\nThank you for your time, and I look forward to the opportunity to connect.\n\nBest regards,\n${name}`,
  };
}

export function buildReferralEmailTemplate(params: {
  contact: OutreachContactSummary;
  tone: EmailTone;
  jobTitle?: string;
  candidateName: string;
}): { subject: string; body: string } {
  const firstName = params.contact.name.split(" ")[0] ?? params.contact.name;
  const roleLabel = params.jobTitle ? `the ${params.jobTitle} role` : "an open role";
  const candidateName = params.candidateName.trim() || "Applicant";

  if (params.tone === "concise") {
    return {
      subject: `Referral inquiry — ${params.contact.company}`,
      body: `Hi ${firstName},\n\nI am preparing to apply for ${roleLabel} at ${params.contact.company}. If you feel my background is a match, I would appreciate a referral or any brief advice.\n\nHappy to share my resume and the role link.\n\nBest,\n${candidateName}`,
    };
  }

  if (params.tone === "friendly") {
    return {
      subject: `Hello from ${candidateName} — ${params.contact.company}`,
      body: `Hi ${firstName},\n\nI hope you are doing well! I came across ${roleLabel} at ${params.contact.company} and wanted to reach out to learn a bit about your experience on the team.\n\nIf you are open to referring me or sharing any quick tips, I would be happy to send over my resume and the job link.\n\nThanks so much,\n${candidateName}`,
    };
  }

  return {
    subject: `Referral Inquiry — ${params.jobTitle ?? "Open Role"} at ${params.contact.company}`,
    body: `Dear ${firstName},\n\nI hope this message finds you well. I am preparing an application for ${roleLabel} at ${params.contact.company}${params.contact.designation ? ` and noticed your work as ${params.contact.designation}` : ""}.\n\nIf you feel my profile is a strong fit, I would be grateful for a referral or any guidance on the hiring process. I can gladly share my resume and the role link.\n\nBest regards,\n${candidateName}`,
  };
}

export function buildLinkedInMessageTemplate(params: {
  contact: OutreachContactSummary;
  tone: EmailTone;
  jobTitle?: string;
  candidateName: string;
}): string {
  const firstName = params.contact.name.split(" ")[0] ?? params.contact.name;
  const roleLabel = params.jobTitle ? `the ${params.jobTitle} opening` : "an open role";
  const candidateName = params.candidateName.trim() || "Applicant";

  if (params.tone === "concise") {
    return `Hi ${firstName} — I'm applying for ${roleLabel} at ${params.contact.company}. Would appreciate a referral if you're comfortable, and happy to share my resume & link. — ${candidateName}`;
  }

  if (params.tone === "friendly") {
    return `Hi ${firstName}! Hope your week is going well. I spotted ${roleLabel} at ${params.contact.company} and would love to hear your take on the team — and if you're open to a referral, I'd be glad to share my resume.`;
  }

  return `Hi ${firstName}, I hope you are doing well. I am planning to apply for ${roleLabel} at ${params.contact.company} and would appreciate any insight on the team or a referral if my background fits. Happy to send my resume and the role link. Thank you!`;
}
