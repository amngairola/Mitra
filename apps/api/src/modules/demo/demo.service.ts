import crypto from "node:crypto";
import type {
  DemoGuestResponse,
  DemoOutreachSampleDTO,
  GmailMessageLogDTO,
  JobDTO,
  PublicPortfolioDTO,
  ReferralContactDTO,
} from "@applyflow/shared";
import { env } from "../../config/env.js";
import type {
  AuthRepository,
  GmailRepository,
  JobsRepository,
  ProfileRepository,
  PublicProfileRepository,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { parseDurationToMs } from "../../utils/authCrypto.js";
import type { AuthService, AuthSessionResult } from "../auth/auth.service.js";

const SAMPLE_NOW = new Date("2026-12-20T09:00:00.000Z");

export function buildGuestDemoPayload(slugOverride = "alex-rivera-demo"): DemoGuestResponse {
  const iso = (daysAgo: number) =>
    new Date(SAMPLE_NOW.getTime() - daysAgo * 86_400_000).toISOString();

  const jobs: JobDTO[] = [
    {
      id: "demo-job-1",
      userId: "demo-guest",
      company: "Linear Labs",
      role: "Full-Stack Product Engineer",
      description:
        "Build fast, reliable web interfaces and PostgreSQL-backed APIs for developer teams. Collaborate closely with design engineering on real-time sync and keyboard-first workflows.",
      location: "Remote / Bengaluru",
      employmentType: "Full-time",
      experienceLevel: "Mid-level",
      salaryRange: "$115k – $145k",
      jobUrl: "https://example.com/jobs/linear-labs-sample",
      sourceType: "MANUAL",
      status: "INTERVIEW",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(2),
      createdAt: iso(10),
      updatedAt: iso(2),
    },
    {
      id: "demo-job-2",
      userId: "demo-guest",
      company: "Northstar Cloud",
      role: "Backend Engineer — Node.js",
      description:
        "Design distributed API gateways, resilient PostgreSQL persistence layers, and low-latency webhook delivery pipelines.",
      location: "Bengaluru, India",
      employmentType: "Full-time",
      experienceLevel: "1–3 years",
      salaryRange: "₹26L – ₹34L",
      jobUrl: "https://example.com/jobs/northstar-sample",
      sourceType: "URL",
      status: "APPLIED",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(5),
      createdAt: iso(12),
      updatedAt: iso(5),
    },
    {
      id: "demo-job-3",
      userId: "demo-guest",
      company: "Helios AI",
      role: "Applied AI Engineer",
      description:
        "Ship structured LLM workflows, evaluation harnesses, and user-facing AI drafting assistants using TypeScript and LangGraph.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Entry – Mid",
      salaryRange: "$125k – $155k",
      jobUrl: "https://example.com/jobs/helios-ai-sample",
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
      company: "Vertex Commerce",
      role: "Software Engineer",
      description:
        "Own checkout reliability, idempotent payment webhooks, and API P95 latency improvements across web and mobile storefronts.",
      location: "Hyderabad, India",
      employmentType: "Full-time",
      experienceLevel: "New Grad",
      salaryRange: "₹18L – ₹24L",
      jobUrl: null,
      sourceType: "MANUAL",
      status: "OFFER",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(7),
      createdAt: iso(20),
      updatedAt: iso(1),
    },
    {
      id: "demo-job-5",
      userId: "demo-guest",
      company: "Vercel Systems",
      role: "Developer Experience Engineer",
      description:
        "Improve Next.js App Router starter workflows, edge runtime diagnostics, and developer onboarding documentation.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "1–3 years",
      salaryRange: "$120k – $145k",
      jobUrl: "https://example.com/jobs/vercel-dx-sample",
      sourceType: "URL",
      status: "INTERVIEW",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(3),
      createdAt: iso(14),
      updatedAt: iso(3),
    },
    {
      id: "demo-job-6",
      userId: "demo-guest",
      company: "Raycast Studio",
      role: "Frontend Platform Engineer",
      description:
        "Architect accessible design system primitives, zero-jank command palettes, and TypeScript client state caching.",
      location: "Remote (EU / India overlap)",
      employmentType: "Full-time",
      experienceLevel: "Mid-level",
      salaryRange: "$110k – $135k",
      jobUrl: null,
      sourceType: "TEXT",
      status: "READY_TO_APPLY",
      emailStatus: "DRAFT",
      emailDraftCount: 1,
      emailSentCount: 0,
      lastEmailAt: iso(2),
      createdAt: iso(4),
      updatedAt: iso(2),
    },
    {
      id: "demo-job-7",
      userId: "demo-guest",
      company: "Stripe Core",
      role: "Backend Software Engineer — Billing",
      description:
        "Build ledger invariants, multi-currency invoicing APIs, and automated reconciliation services.",
      location: "Bengaluru, India",
      employmentType: "Full-time",
      experienceLevel: "2–4 years",
      salaryRange: "₹32L – ₹42L",
      jobUrl: "https://example.com/jobs/stripe-billing-sample",
      sourceType: "MANUAL",
      status: "APPLIED",
      emailStatus: "NOT_SENT",
      emailDraftCount: 0,
      emailSentCount: 0,
      lastEmailAt: null,
      createdAt: iso(8),
      updatedAt: iso(8),
    },
    {
      id: "demo-job-8",
      userId: "demo-guest",
      company: "Supabase Data",
      role: "Postgres Platform Engineer",
      description:
        "Contribute to connection pooling reliability, real-time CDC streaming, and developer studio tooling.",
      location: "Remote",
      employmentType: "Full-time",
      experienceLevel: "Mid-level",
      salaryRange: "$115k – $140k",
      jobUrl: null,
      sourceType: "SCREENSHOT",
      status: "READY_TO_APPLY",
      emailStatus: "NOT_SENT",
      emailDraftCount: 0,
      emailSentCount: 0,
      lastEmailAt: null,
      createdAt: iso(6),
      updatedAt: iso(6),
    },
    {
      id: "demo-job-9",
      userId: "demo-guest",
      company: "Horizon FinTech",
      role: "Full-Stack Engineer",
      description:
        "Develop React treasury dashboards and automated compliance checks.",
      location: "Mumbai, India",
      employmentType: "Full-time",
      experienceLevel: "1–2 years",
      salaryRange: "₹20L – ₹26L",
      jobUrl: null,
      sourceType: "MANUAL",
      status: "WITHDRAWN",
      emailStatus: "SENT",
      emailDraftCount: 0,
      emailSentCount: 1,
      lastEmailAt: iso(15),
      createdAt: iso(22),
      updatedAt: iso(11),
    },
  ];

  const referrals: ReferralContactDTO[] = [
    {
      id: "demo-ref-1",
      userId: "demo-guest",
      name: "Priya Nair",
      company: "Linear Labs",
      designation: "Senior Software Engineer",
      email: "priya.nair@example.com",
      linkedinUrl: "https://linkedin.com/in/example-priya-nair",
      notes: "Met at a TypeScript meetup. Offered to share team context and refer for product engineering.",
      sourceType: "MANUAL",
      createdAt: iso(9),
      updatedAt: iso(9),
    },
    {
      id: "demo-ref-2",
      userId: "demo-guest",
      name: "Rohan Mehta",
      company: "Northstar Cloud",
      designation: "Engineering Manager",
      email: "rohan.mehta@example.com",
      linkedinUrl: "https://linkedin.com/in/example-rohan-mehta",
      notes: "University alum leading platform infrastructure and Node.js backend hiring.",
      sourceType: "MANUAL",
      createdAt: iso(11),
      updatedAt: iso(11),
    },
    {
      id: "demo-ref-3",
      userId: "demo-guest",
      name: "Elena Park",
      company: "Helios AI",
      designation: "Talent Partner",
      email: "elena.park@example.com",
      linkedinUrl: "https://linkedin.com/in/example-elena-park",
      notes: "Shared public hiring note for Applied AI Engineer candidates.",
      sourceType: "TEXT",
      createdAt: iso(2),
      updatedAt: iso(2),
    },
    {
      id: "demo-ref-4",
      userId: "demo-guest",
      name: "Siddharth Rao",
      company: "Vercel Systems",
      designation: "Staff DX Engineer",
      email: "siddharth.rao@example.com",
      linkedinUrl: "https://linkedin.com/in/example-siddharth-rao",
      notes: "Reviewed SyncBoard open-source PRs; great fit to ask for interview prep tips.",
      sourceType: "MANUAL",
      createdAt: iso(13),
      updatedAt: iso(13),
    },
    {
      id: "demo-ref-5",
      userId: "demo-guest",
      name: "Ananya Kapoor",
      company: "Stripe Core",
      designation: "Backend Engineer",
      email: "ananya.kapoor@example.com",
      linkedinUrl: "https://linkedin.com/in/example-ananya-kapoor",
      notes: "NIT alum working on the billing ledger team in Bengaluru.",
      sourceType: "MANUAL",
      createdAt: iso(7),
      updatedAt: iso(7),
    },
    {
      id: "demo-ref-6",
      userId: "demo-guest",
      name: "Marcus Chen",
      company: "Raycast Studio",
      designation: "Product Engineer",
      email: "marcus.chen@example.com",
      linkedinUrl: "https://linkedin.com/in/example-marcus-chen",
      notes: "Connected after UI keyboard accessibility workshop.",
      sourceType: "TEXT",
      createdAt: iso(4),
      updatedAt: iso(4),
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
      subject: "Quick note about the Full-Stack Product Engineer role at Linear Labs",
      createdAt: iso(2),
    },
    {
      id: "demo-log-2",
      jobId: "demo-job-2",
      action: "SENT",
      gmailDraftId: null,
      gmailMessageId: "sample-msg-2",
      recipientEmail: "rohan.mehta@example.com",
      subject: "Backend Engineer — Node.js application follow-up",
      createdAt: iso(5),
    },
    {
      id: "demo-log-3",
      jobId: "demo-job-3",
      action: "DRAFT",
      gmailDraftId: "sample-draft-1",
      gmailMessageId: null,
      recipientEmail: "elena.park@example.com",
      subject: "Applied AI Engineer — portfolio & LangGraph project walkthrough",
      createdAt: iso(1),
    },
    {
      id: "demo-log-4",
      jobId: "demo-job-5",
      action: "SENT",
      gmailDraftId: null,
      gmailMessageId: "sample-msg-3",
      recipientEmail: "siddharth.rao@example.com",
      subject: "Thank you for the referral — Developer Experience Engineer",
      createdAt: iso(3),
    },
    {
      id: "demo-log-5",
      jobId: "demo-job-6",
      action: "DRAFT",
      gmailDraftId: "sample-draft-2",
      gmailMessageId: null,
      recipientEmail: "marcus.chen@example.com",
      subject: "Frontend Platform Engineer referral inquiry — Alex Rivera",
      createdAt: iso(2),
    },
    {
      id: "demo-log-6",
      jobId: "demo-job-4",
      action: "SENT",
      gmailDraftId: null,
      gmailMessageId: "sample-msg-4",
      recipientEmail: "careers@vertexcommerce.example",
      subject: "Following up on final round — Software Engineer",
      createdAt: iso(7),
    },
  ];

  const outreachSamples: DemoOutreachSampleDTO[] = [
    {
      id: "sample-linear",
      channel: "email",
      purposeLabel: "Direct job application",
      company: "Linear Labs",
      role: "Full-Stack Product Engineer",
      recipientName: "Priya Nair",
      recipientEmail: "priya.nair@example.com",
      alternatives: [
        {
          id: "sample-alt-1",
          style: "project_focused",
          label: "Balanced & Direct",
          subject: "Full-Stack Product Engineer — real-time sync & React experience",
          body: "Hi Priya,\n\nI saw the Full-Stack Product Engineer opening at Linear Labs and wanted to share my background.\n\nMost recently, I built SyncBoard, a real-time collaborative workspace in Next.js, Socket.IO, and PostgreSQL, and interned at CloudForge Systems where I cut API P95 latency by 42%.\n\nIf it looks like a fit, I would be grateful for a referral or quick chat on the team's roadmap.\n\nBest regards,\nAlex Rivera",
          wordCount: 68,
        },
        {
          id: "sample-alt-2",
          style: "concise",
          label: "Concise",
          subject: "Quick note on Full-Stack Product Engineer at Linear Labs",
          body: "Hi Priya,\n\nGreat meeting you at the TypeScript meetup! I'm applying for Linear Labs' Full-Stack Product Engineer role.\n\nWith SyncBoard (Next.js + WebSockets) and backend latency optimization work at CloudForge Systems, I'd love to contribute to your product engineering team. Would you be open to referring me?\n\nThanks,\nAlex Rivera",
          wordCount: 53,
        },
      ],
    },
    {
      id: "sample-linkedin-referral",
      channel: "linkedin",
      purposeLabel: "Direct referral request",
      company: "Vercel Systems",
      role: "Developer Experience Engineer",
      recipientName: "Siddharth Rao",
      alternatives: [
        {
          id: "sample-li-1",
          style: "friendly",
          label: "Warm Referral Note",
          subject: null,
          body: "Hi Siddharth — thanks again for your feedback on my SyncBoard PRs! I just noticed the Developer Experience Engineer opening at Vercel Systems. Given my work on Next.js App Router workflows and TypeScript tooling, I'd really appreciate a quick referral if you feel comfortable.",
          wordCount: 44,
        },
      ],
    },
  ];

  const portfolio: PublicPortfolioDTO = {
    slug: slugOverride,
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
      "Redis",
    ],
    experience: [
      {
        company: "CloudForge Systems",
        designation: "Software Engineering Intern",
        description:
          "Built internal analytics APIs reducing P95 query latency by 42%.\nDelivered end-to-end dashboard filters used by 120+ internal operators.",
        startDate: "2024-05-01T00:00:00.000Z",
        endDate: "2024-08-01T00:00:00.000Z",
      },
      {
        company: "DevPulse Open Source",
        designation: "Core Maintainer (Part-time)",
        description:
          "Maintained TypeScript SDK releases and automated CI regression checks across 4 packages.",
        startDate: "2023-11-01T00:00:00.000Z",
        endDate: "2024-04-01T00:00:00.000Z",
      },
    ],
    education: [
      {
        institution: "National Institute of Technology",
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
        technologies: ["Node.js", "Express", "Prisma", "Redis"],
        githubUrl: "https://github.com/example/pulseapi",
        projectUrl: "https://pulseapi.example.com",
        featured: true,
      },
      {
        name: "PromptEval Studio",
        description:
          "Regression testing CLI and dashboard for structured LangGraph agent outputs.",
        technologies: ["TypeScript", "LangGraph", "Gemini"],
        githubUrl: "https://github.com/example/prompteval",
        projectUrl: "https://prompteval.example.com",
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
      {
        label: "Portfolio Site",
        url: "https://alexrivera.example.com",
        description: "Personal engineering notes & demos",
        category: "PORTFOLIO",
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
    label: "Demo Mode — Isolated Sample Workspace",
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
      appliedCount: jobs.filter((j) => j.status === "APPLIED").length,
      interviewCount: jobs.filter((j) => j.status === "INTERVIEW").length,
      offerCount: jobs.filter((j) => j.status === "OFFER").length,
      referralsCount: referrals.length,
      emailsSentCount: emailLogs.filter((l) => l.action === "SENT").length,
    },
    jobs,
    referrals,
    emailLogs,
    portfolio,
    outreachSamples,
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

  private async seedUserSampleData(userId: string, slugSuffix: string): Promise<void> {
    const sampleSlug = `alex-rivera-demo-${slugSuffix}`;
    const sample = buildGuestDemoPayload(sampleSlug);

    // Stage 1: Profile + independent entities in parallel for fast guest provisioning.
    const [_, __, createdProjects, createdLinks] = await Promise.all([
      this.profileRepo.upsertProfile(userId, sample.profile.summary, "Alex Rivera (Guest)", {
        preferredRoles: ["Full-Stack Engineer", "Backend Engineer", "Applied AI Engineer"],
        location: sample.profile.location,
        availability: sample.profile.availability,
      }),
      Promise.all(
        sample.profile.skills.map((skill) =>
          this.profileRepo.createSkill(userId, skill).catch(() => null),
        ),
      ),
      Promise.all(
        sample.portfolio.projects.map(async (proj) => ({
          featured: proj.featured,
          entity: await this.profileRepo.createProject(userId, {
            name: proj.name,
            description: proj.description,
            technologies: proj.technologies,
            githubUrl: proj.githubUrl,
            projectUrl: proj.projectUrl,
          }),
        })),
      ),
      Promise.all([
        ...sample.portfolio.links.map((link) =>
          this.profileRepo.createLink(userId, {
            label: link.label,
            url: link.url,
            description: link.description,
            category: link.category,
            isActive: true,
          }),
        ),
        ...(sample.portfolio.resumeLink
          ? [
              this.profileRepo.createLink(userId, {
                label: sample.portfolio.resumeLink.label,
                url: sample.portfolio.resumeLink.url,
                description: sample.portfolio.resumeLink.description,
                category: "RESUME",
                isActive: true,
              }),
            ]
          : []),
      ]),
      Promise.all(
        sample.portfolio.experience.map((exp) =>
          this.profileRepo.createExperience(userId, {
            company: exp.company,
            designation: exp.designation,
            description: exp.description,
            startDate: exp.startDate ? new Date(exp.startDate) : null,
            endDate: exp.endDate ? new Date(exp.endDate) : null,
          }),
        ),
      ),
      Promise.all(
        sample.portfolio.education.map((edu) =>
          this.profileRepo.createEducation(userId, {
            institution: edu.institution,
            degree: edu.degree,
            fieldOfStudy: edu.fieldOfStudy,
            startDate: edu.startDate ? new Date(edu.startDate) : null,
            endDate: edu.endDate ? new Date(edu.endDate) : null,
            description: edu.description,
          }),
        ),
      ),
      this.profileRepo.saveResume(userId, {
        fileUrl: "/uploads/resumes/demo-sample.pdf",
        extractedText:
          "Alex Rivera — Full-Stack & Applied AI Engineer\nSkills: TypeScript, React.js, Next.js, Node.js, PostgreSQL, Prisma, LangGraph, Docker, Redis\nSample guest workspace resume for exploring Mitraa.",
      }),
      Promise.all(
        sample.referrals.map((ref) =>
          this.referralsRepo.create(userId, {
            name: ref.name,
            company: ref.company,
            designation: ref.designation,
            email: ref.email,
            linkedinUrl: ref.linkedinUrl,
            notes: ref.notes,
            sourceType: ref.sourceType,
          }),
        ),
      ),
    ]);

    const projectIds = createdProjects.filter((p) => p.featured).map((p) => p.entity.id);
    const visibleLinkIds = createdLinks.map((l) => l.id);

    // Stage 2: Create jobs and link email logs + public profile preview.
    const createdJobs = await Promise.all(
      sample.jobs.map(async (job) => ({
        sampleId: job.id,
        entity: await this.jobsRepo.create(userId, {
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
        }),
      })),
    );
    const jobIdMap = new Map(createdJobs.map((j) => [j.sampleId, j.entity.id]));

    await Promise.all([
      ...sample.emailLogs.map((log) =>
        this.gmailRepo.createLog({
          userId,
          jobId: log.jobId ? (jobIdMap.get(log.jobId) ?? null) : null,
          action: log.action,
          gmailDraftId: log.gmailDraftId,
          gmailMessageId: log.gmailMessageId,
          recipientEmail: log.recipientEmail,
          subject: log.subject,
        }),
      ),
      this.publicProfileRepo
        .upsert(userId, {
          slug: sampleSlug,
          allowIndexing: false,
          templateId: "basic",
          theme: "navy",
          accentColor: "orange",
          fontFamily: "sans",
          displayName: "Alex Rivera",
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
        })
        .then(() => this.publicProfileRepo.setPublished(userId, false)),
    ]);

    void _;
    void __;
  }

  /**
   * Provisions a unique, isolated guest session with its own sample dataset and configurable expiry.
   * Guest sessions never share data with each other or access permanent user records.
   */
  async loginAsDemo(): Promise<AuthSessionResult> {
    const guestId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const guestEmail = `guest_${guestId}@guest.mitraa.local`;

    const guestUser = await this.authRepo.createUser({
      name: "Alex Rivera (Guest)",
      email: guestEmail,
      passwordHash: null,
      authProvider: "GUEST",
      googleId: null,
      isDemo: true,
      planTier: "FREE",
    });

    await this.seedUserSampleData(guestUser.id, guestId);

    // Best-effort non-blocking cleanup of expired guest workspaces past configured TTL.
    if (this.authRepo.cleanupExpiredGuests) {
      const ttlMs = parseDurationToMs(env.GUEST_SESSION_TTL);
      const cutoff = new Date(Date.now() - ttlMs);
      void this.authRepo.cleanupExpiredGuests(cutoff).catch(() => {});
    }

    return this.authService.issueSessionForUser(guestUser);
  }

  async resetDemoData(userId: string): Promise<void> {
    const user = await this.authRepo.findUserById(userId);
    if (!user || !user.isDemo) {
      throw new AppError(403, "FORBIDDEN", "Only a guest workspace can be reset.");
    }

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

    await Promise.all([
      ...jobs.jobs.map((j) => this.jobsRepo.delete(userId, j.id)),
      ...refs.referrals.map((r) => this.referralsRepo.delete(userId, r.id)),
      ...skills.map((s) => this.profileRepo.deleteSkill(userId, s.id)),
      ...projects.map((p) => this.profileRepo.deleteProject(userId, p.id)),
      ...exp.map((e) => this.profileRepo.deleteExperience(userId, e.id)),
      ...edu.map((ed) => this.profileRepo.deleteEducation(userId, ed.id)),
      ...links.map((l) => this.profileRepo.deleteLink(userId, l.id)),
      ...(this.profileRepo.deleteResume
        ? resumes.map((res) => this.profileRepo.deleteResume!(userId, res.id))
        : []),
    ]);

    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    await this.seedUserSampleData(userId, suffix);
  }
}
