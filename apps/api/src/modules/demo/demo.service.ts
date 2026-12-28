import {
  DEMO_LOGIN_CREDENTIALS,
  type DemoGuestResponse,
  type GmailMessageLogDTO,
  type JobDTO,
  type PublicPortfolioDTO,
  type ReferralContactDTO,
} from "@applyflow/shared";
import type {
  AuthRepository,
  GmailRepository,
  JobsRepository,
  ProfileRepository,
  PublicProfileRepository,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { hashPassword } from "../../utils/authCrypto.js";
import type { AuthService, AuthSessionResult } from "../auth/auth.service.js";

const SAMPLE_NOW = new Date("2026-12-20T09:00:00.000Z");

export function buildGuestDemoPayload(): DemoGuestResponse {
  const iso = (daysAgo: number) =>
    new Date(SAMPLE_NOW.getTime() - daysAgo * 86_400_000).toISOString();

  const jobs: JobDTO[] = [
    {
      id: "demo-job-1",
      userId: "demo-guest",
      company: "Linear Labs (Sample)",
      role: "Full-Stack Product Engineer",
      description:
        "Build fast, reliable web interfaces and PostgreSQL-backed APIs for developer teams.",
      location: "Remote / Bengaluru",
      employmentType: "Full-time",
      experienceLevel: "Mid-level",
      salaryRange: "$110k – $140k",
      jobUrl: "https://example.com/jobs/linear-labs-sample",
      sourceType: "MANUAL",
      status: "INTERVIEW",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(3),
      createdAt: iso(10),
      updatedAt: iso(3),
    },
    {
      id: "demo-job-2",
      userId: "demo-guest",
      company: "Northstar Cloud (Sample)",
      role: "Backend Engineer — Node.js",
      description: "Design distributed job queues, API gateways, and observability pipelines.",
      location: "Bengaluru, India",
      employmentType: "Full-time",
      experienceLevel: "1–3 years",
      salaryRange: "₹24L – ₹32L",
      jobUrl: "https://example.com/jobs/northstar-sample",
      sourceType: "URL",
      status: "APPLIED",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(6),
      createdAt: iso(12),
      updatedAt: iso(6),
    },
    {
      id: "demo-job-3",
      userId: "demo-guest",
      company: "Helios AI (Sample)",
      role: "Applied AI Engineer",
      description: "Ship LLM workflows, RAG evaluation pipelines, and user-facing agent tools.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Entry – Mid",
      salaryRange: "$120k – $150k",
      jobUrl: null,
      sourceType: "TEXT",
      status: "SAVED",
      emailStatus: "DRAFT",
      emailDraftCount: 1,
      emailSentCount: 0,
      lastEmailAt: iso(1),
      createdAt: iso(2),
      updatedAt: iso(1),
    },
    {
      id: "demo-job-4",
      userId: "demo-guest",
      company: "Vertex Commerce (Sample)",
      role: "Software Engineer",
      description: "Own checkout reliability and API latency improvements across web & mobile.",
      location: "Hyderabad, India",
      employmentType: "Full-time",
      experienceLevel: "New Grad",
      salaryRange: "₹18L – ₹24L",
      jobUrl: null,
      sourceType: "MANUAL",
      status: "OFFER",
      emailStatus: "NOT_SENT",
      emailDraftCount: 0,
      emailSentCount: 0,
      lastEmailAt: null,
      createdAt: iso(20),
      updatedAt: iso(1),
    },
  ];

  const referrals: ReferralContactDTO[] = [
    {
      id: "demo-ref-1",
      userId: "demo-guest",
      name: "Priya Nair (Sample)",
      company: "Linear Labs (Sample)",
      designation: "Senior Software Engineer",
      email: "priya.nair@example.com",
      linkedinUrl: "https://linkedin.com/in/example-priya-nair",
      notes: "Met at a TypeScript meetup. Open to sharing team context.",
      sourceType: "MANUAL",
      createdAt: iso(9),
      updatedAt: iso(9),
    },
    {
      id: "demo-ref-2",
      userId: "demo-guest",
      name: "Rohan Mehta (Sample)",
      company: "Northstar Cloud (Sample)",
      designation: "Engineering Manager",
      email: "rohan.mehta@example.com",
      linkedinUrl: "https://linkedin.com/in/example-rohan-mehta",
      notes: "University alum working on platform infrastructure.",
      sourceType: "MANUAL",
      createdAt: iso(11),
      updatedAt: iso(11),
    },
    {
      id: "demo-ref-3",
      userId: "demo-guest",
      name: "Elena Park (Sample)",
      company: "Helios AI (Sample)",
      designation: "Talent Partner",
      email: "elena.park@example.com",
      linkedinUrl: null,
      notes: "Shared public careers note about applied AI hiring.",
      sourceType: "TEXT",
      createdAt: iso(2),
      updatedAt: iso(2),
    },
  ];

  const emailLogs: GmailMessageLogDTO[] = [
    {
      id: "demo-log-1",
      jobId: "demo-job-1",
      action: "SENT",
      gmailDraftId: null,
      gmailMessageId: "sample-msg-1",
      recipientEmail: "priya.nair@example.com",
      subject: "Quick note about the Full-Stack Product Engineer role",
      createdAt: iso(3),
    },
    {
      id: "demo-log-2",
      jobId: "demo-job-2",
      action: "SENT",
      gmailDraftId: null,
      gmailMessageId: "sample-msg-2",
      recipientEmail: "rohan.mehta@example.com",
      subject: "Backend Engineer — Node.js application follow-up",
      createdAt: iso(6),
    },
    {
      id: "demo-log-3",
      jobId: "demo-job-3",
      action: "DRAFT",
      gmailDraftId: "sample-draft-1",
      gmailMessageId: null,
      recipientEmail: "elena.park@example.com",
      subject: "Applied AI Engineer — portfolio & project walkthrough",
      createdAt: iso(1),
    },
  ];

  const portfolio: PublicPortfolioDTO = {
    slug: "alex-rivera-demo",
    allowIndexing: false,
    templateId: "basic",
    theme: "navy",
    accentColor: "orange",
    fontFamily: "sans",
    name: "Alex Rivera",
    headline: "Full-Stack & Applied AI Engineer",
    about:
      "I design reliable web platforms, real-time APIs, and practical AI developer tools. Focused on shipping clean architecture with measurable speed and maintainability.",
    profileImage: null,
    location: "Bengaluru, India",
    availability: "Open to Work",
    contactEmail: "alex.demo@example.com",
    contactPhone: null,
    skills: [
      "TypeScript",
      "React.js",
      "Next.js",
      "Node.js",
      "Express.js",
      "PostgreSQL",
      "Prisma",
      "LangGraph",
      "Docker",
    ],
    experience: [
      {
        company: "CloudForge Systems (Sample)",
        designation: "Software Engineering Intern",
        description:
          "Built internal analytics APIs reducing P95 query latency by 42%.\nDelivered end-to-end dashboard filters used by 120+ internal operators.",
        startDate: "2024-05-01T00:00:00.000Z",
        endDate: "2024-08-01T00:00:00.000Z",
      },
    ],
    education: [
      {
        institution: "National Institute of Technology (Sample)",
        degree: "B.Tech",
        fieldOfStudy: "Computer Science",
        startDate: "2021-08-01T00:00:00.000Z",
        endDate: "2025-05-01T00:00:00.000Z",
        description: "Coursework in distributed systems, databases, and machine learning.",
      },
    ],
    projects: [
      {
        name: "SyncBoard",
        description:
          "Real-time collaborative engineering workspace with live cursors, inline review threads, and offline-first sync.",
        technologies: ["Next.js", "Socket.IO", "PostgreSQL", "TypeScript"],
        githubUrl: "https://github.com/example/syncboard",
        projectUrl: "https://syncboard.example.com",
        featured: true,
      },
      {
        name: "PulseAPI",
        description:
          "Lightweight API uptime monitor and alert router with latency percentile charts and webhook retries.",
        technologies: ["Node.js", "Express", "Prisma"],
        githubUrl: "https://github.com/example/pulseapi",
        projectUrl: "https://pulseapi.example.com",
        featured: false,
      },
    ],
    links: [
      {
        label: "GitHub",
        url: "https://github.com/example",
        description: "Open-source repositories and side projects",
        category: "GITHUB",
      },
      {
        label: "LinkedIn",
        url: "https://linkedin.com/in/example",
        description: "Career background and updates",
        category: "LINKEDIN",
      },
      {
        label: "LeetCode",
        url: "https://leetcode.com/u/example",
        description: "Problem solving & DSA profile",
        category: "LEETCODE",
      },
    ],
    resumeLink: {
      label: "View Resume",
      url: "https://example.com/resume-sample.pdf",
      description: "Latest sample resume",
      category: "RESUME",
    },
    videos: [],
    certifications: [],
    achievements: [],
  };

  return {
    isDemo: true,
    label: "Demo Mode — Sample Data Only",
    profile: {
      name: "Alex Rivera",
      headline: "Full-Stack & Applied AI Engineer",
      location: "Bengaluru, India",
      availability: "Open to Work",
      summary: portfolio.about ?? "",
      skills: portfolio.skills,
    },
    metrics: {
      totalJobs: jobs.length,
      appliedCount: 1,
      interviewCount: 1,
      offerCount: 1,
      referralsCount: referrals.length,
      emailsSentCount: 2,
    },
    jobs,
    referrals,
    emailLogs,
    portfolio,
  };
}

export class DemoService {
  constructor(
    private readonly authRepo: AuthRepository,
    private readonly authService: AuthService,
    private readonly profileRepo: ProfileRepository,
    private readonly jobsRepo: JobsRepository,
    private readonly referralsRepo: ReferralsRepository,
    private readonly gmailRepo: GmailRepository,
    private readonly publicProfileRepo: PublicProfileRepository,
  ) {}

  getGuestData(): DemoGuestResponse {
    return buildGuestDemoPayload();
  }

  private async ensureDemoUser() {
    const email = DEMO_LOGIN_CREDENTIALS.email.toLowerCase();
    let user = await this.authRepo.findUserByEmail(email);
    if (!user) {
      const passwordHash = await hashPassword(DEMO_LOGIN_CREDENTIALS.password);
      user = await this.authRepo.createUser({
        name: "Alex Rivera (Demo)",
        email,
        passwordHash,
        authProvider: "EMAIL",
        isDemo: true,
        planTier: "FREE",
      });
    } else if (!user.isDemo) {
      // Never repurpose a real user account as a demo account.
      throw new AppError(403, "DEMO_UNAVAILABLE", "Demo account is currently unavailable.");
    }
    return user;
  }

  private async seedUserSampleData(userId: string): Promise<void> {
    const sample = buildGuestDemoPayload();

    await this.profileRepo.upsertProfile(userId, sample.profile.summary, "Alex Rivera (Demo)", {
      preferredRoles: ["Full-Stack Engineer", "Backend Engineer", "Applied AI Engineer"],
      location: sample.profile.location,
      availability: sample.profile.availability,
    });

    for (const skill of sample.profile.skills) {
      try {
        await this.profileRepo.createSkill(userId, skill);
      } catch {
        // ignore duplicates
      }
    }

    const projectIds: string[] = [];
    for (const proj of sample.portfolio.projects) {
      const created = await this.profileRepo.createProject(userId, {
        name: proj.name,
        description: proj.description,
        technologies: proj.technologies,
        githubUrl: proj.githubUrl,
        projectUrl: proj.projectUrl,
      });
      if (proj.featured) projectIds.push(created.id);
    }

    for (const exp of sample.portfolio.experience) {
      await this.profileRepo.createExperience(userId, {
        company: exp.company,
        designation: exp.designation,
        description: exp.description,
        startDate: exp.startDate ? new Date(exp.startDate) : null,
        endDate: exp.endDate ? new Date(exp.endDate) : null,
      });
    }

    for (const edu of sample.portfolio.education) {
      await this.profileRepo.createEducation(userId, {
        institution: edu.institution,
        degree: edu.degree,
        fieldOfStudy: edu.fieldOfStudy,
        startDate: edu.startDate ? new Date(edu.startDate) : null,
        endDate: edu.endDate ? new Date(edu.endDate) : null,
        description: edu.description,
      });
    }

    const visibleLinkIds: string[] = [];
    for (const link of sample.portfolio.links) {
      const created = await this.profileRepo.createLink(userId, {
        label: link.label,
        url: link.url,
        description: link.description,
        category: link.category,
        isActive: true,
      });
      visibleLinkIds.push(created.id);
    }

    if (sample.portfolio.resumeLink) {
      const created = await this.profileRepo.createLink(userId, {
        label: sample.portfolio.resumeLink.label,
        url: sample.portfolio.resumeLink.url,
        description: sample.portfolio.resumeLink.description,
        category: "RESUME",
        isActive: true,
      });
      visibleLinkIds.push(created.id);
    }

    await this.profileRepo.saveResume(userId, {
      fileUrl: "/uploads/resumes/demo-sample.pdf",
      extractedText:
        "Alex Rivera — Full-Stack & Applied AI Engineer\nSkills: TypeScript, React.js, Next.js, Node.js, PostgreSQL, Prisma, LangGraph, Docker\nSample demo resume for exploring Mitraa.",
    });

    const jobIdMap = new Map<string, string>();
    for (const job of sample.jobs) {
      const created = await this.jobsRepo.create(userId, {
        company: job.company,
        role: job.role,
        description: job.description,
        location: job.location,
        employmentType: job.employmentType,
        experienceLevel: job.experienceLevel,
        salaryRange: job.salaryRange,
        jobUrl: job.jobUrl,
        sourceType: job.sourceType,
        status: job.status,
      });
      jobIdMap.set(job.id, created.id);
    }

    for (const ref of sample.referrals) {
      await this.referralsRepo.create(userId, {
        name: ref.name,
        company: ref.company,
        designation: ref.designation,
        email: ref.email,
        linkedinUrl: ref.linkedinUrl,
        notes: ref.notes,
        sourceType: ref.sourceType,
      });
    }

    for (const log of sample.emailLogs) {
      await this.gmailRepo.createLog({
        userId,
        jobId: log.jobId ? (jobIdMap.get(log.jobId) ?? null) : null,
        action: log.action,
        gmailDraftId: log.gmailDraftId,
        gmailMessageId: log.gmailMessageId,
        recipientEmail: log.recipientEmail,
        subject: log.subject,
      });
    }

    await this.publicProfileRepo.upsert(userId, {
      slug: "alex-rivera-demo",
      allowIndexing: false,
      templateId: "basic",
      theme: "navy",
      accentColor: "orange",
      fontFamily: "sans",
      displayName: null,
      headline: sample.portfolio.headline,
      about: sample.portfolio.about,
      locationOverride: null,
      availabilityOverride: null,
      profileImage: null,
      contactEmail: sample.portfolio.contactEmail,
      showContactEmail: true,
      publicPhone: null,
      showPhone: false,
      showAvailability: true,
      visibleSections: {
        profileImage: true,
        name: true,
        headline: true,
        about: true,
        location: true,
        skills: true,
        education: true,
        experience: true,
        projects: true,
        projectLinks: true,
        professionalLinks: true,
        resumeLink: true,
        introVideo: false,
        walkthroughVideos: false,
        certifications: false,
        achievements: false,
        contactEmail: true,
        contactPhone: false,
      },
      featuredProjectIds: projectIds,
      hiddenProjectIds: [],
      visibleLinkIds,
      certifications: [],
      achievements: [],
      careerSnapshot: null,
      overriddenFields: [],
      lastSyncedAt: new Date(),
    });
    await this.publicProfileRepo.setPublished(userId, true);
  }

  async loginAsDemo(): Promise<AuthSessionResult> {
    const user = await this.ensureDemoUser();
    const existingJobs = await this.jobsRepo.list(user.id, { page: 1, limit: 1, sort: "newest" });
    if (existingJobs.total === 0) {
      await this.seedUserSampleData(user.id);
    }
    return this.authService.issueSessionForUser(user);
  }

  async resetDemoData(userId: string): Promise<void> {
    const user = await this.authRepo.findUserById(userId);
    if (!user || !user.isDemo) {
      throw new AppError(403, "FORBIDDEN", "Only the demo account can be reset.");
    }

    // Clear ONLY this demo user's sample records.
    const [jobs, refs, skills, projects, exp, edu, links, resumes] = await Promise.all([
      this.jobsRepo.list(userId, { page: 1, limit: 100, sort: "newest" }),
      this.referralsRepo.list(userId, { page: 1, limit: 100 }),
      this.profileRepo.listSkills(userId),
      this.profileRepo.listProjects(userId),
      this.profileRepo.listExperience(userId),
      this.profileRepo.listEducation(userId),
      this.profileRepo.listLinks(userId),
      this.profileRepo.listResumes ? this.profileRepo.listResumes(userId) : Promise.resolve([]),
    ]);

    for (const j of jobs.jobs) await this.jobsRepo.delete(userId, j.id);
    for (const r of refs.referrals) await this.referralsRepo.delete(userId, r.id);
    for (const s of skills) await this.profileRepo.deleteSkill(userId, s.id);
    for (const p of projects) await this.profileRepo.deleteProject(userId, p.id);
    for (const e of exp) await this.profileRepo.deleteExperience(userId, e.id);
    for (const ed of edu) await this.profileRepo.deleteEducation(userId, ed.id);
    for (const l of links) await this.profileRepo.deleteLink(userId, l.id);
    if (this.profileRepo.deleteResume) {
      for (const res of resumes) await this.profileRepo.deleteResume(userId, res.id);
    }

    await this.seedUserSampleData(userId);
  }
}
