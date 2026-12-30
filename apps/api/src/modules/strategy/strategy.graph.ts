import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import {
  Annotation,
  Command,
  END,
  MemorySaver,
  START,
  StateGraph,
  isInterrupted,
  interrupt,
} from "@langchain/langgraph";
import {
  STRATEGY_STEP_LABELS,
  STRATEGY_STEP_ORDER,
  type ApproveStrategyRequest,
  type JobStatus,
  type OutreachPurpose,
  type OutreachTone,
  type StrategyCandidateEvidence,
  type StrategyEmailDraft,
  type StrategyExecutionSnapshot,
  type StrategyFinalReview,
  type StrategyFollowUpPlan,
  type StrategyJdAnalysis,
  type StrategyProjectSelectionItem,
  type StrategyReferralContact,
  type StrategySkillGap,
  type StrategySseEvent,
  type StrategyStepMetric,
  type StrategyStepName,
  type StrategyTokenUsage,
} from "@applyflow/shared";
import { z } from "zod";
import { env } from "../../config/env.js";
import type {
  JobEntity,
  JobsRepository,
  ProfileRepository,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { extractJobDetailsFromText } from "../../utils/jobExtractor.js";
import { defaultTesseractOcrEngine } from "../../utils/ocr.js";
import type { StrategyEmailStreamer } from "../ai/strategyEmailStreamer.js";
import {
  analyzeJobToProfileMatch,
  buildRelevanceMap,
  extractJobRequirements,
  extractQuantifiedAchievements,
  rankProjectsForRole,
  selectRelevantLinks,
} from "../outreach/outreach.analyzer.js";
import { retrieveUserOutreachEntities } from "../outreach/outreach.context.js";
import type { CareerContext } from "../outreach/outreach.types.js";
import { collectFactualityWarnings } from "../outreach/outreach.validator.js";
import { ReferralsService } from "../referrals/referrals.service.js";

export interface JdAnalyzerResult {
  analysis: StrategyJdAnalysis;
  tokenUsage: StrategyTokenUsage | null;
  model: string;
}

export type JdAnalyzerFn = (
  job: JobEntity,
  signal?: AbortSignal,
) => Promise<JdAnalyzerResult>;

export interface StrategyGraphDeps {
  profileRepo: ProfileRepository;
  jobsRepo: JobsRepository;
  referralsRepo: ReferralsRepository;
  emailStreamer: StrategyEmailStreamer;
  jdAnalyzer?: JdAnalyzerFn;
}

export interface StrategyRuntimeHooks {
  emit: (event: StrategySseEvent) => void;
  updateStepMetric: (step: StrategyStepName, patch: Partial<StrategyStepMetric>) => Promise<void>;
  persistPartialSnapshot: (patch: Partial<StrategyExecutionSnapshot>) => Promise<void>;
  signal?: AbortSignal;
}

export interface StrategyRuntimeRegistry {
  getHooks: (executionId: string) => StrategyRuntimeHooks | undefined;
}

const aiJdStructuredSchema = z.object({
  summary: z.string().min(10).max(600),
  requiredSkills: z.array(z.string().min(1).max(60)).max(20),
  preferredSkills: z.array(z.string().min(1).max(60)).max(15),
  responsibilities: z.array(z.string().min(4).max(240)).max(10),
  experienceRequirements: z.array(z.string().min(2).max(180)).max(8),
  importantKeywords: z.array(z.string().min(1).max(60)).max(20),
  qualifications: z.array(z.string().min(3).max(220)).max(10),
  roleExpectations: z.array(z.string().min(3).max(220)).max(10),
});

function dedupeStrings(items: string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function collectCandidateLinks(career: CareerContext) {
  const out: Array<{ label: string; url: string; category: string }> = [];
  const push = (label: string, url: string | undefined, category: string) => {
    if (!url) return;
    out.push({ label, url, category });
  };
  push("Resume", career.links.resume, "RESUME");
  push("Portfolio", career.links.portfolio, "PORTFOLIO");
  push("GitHub", career.links.github, "GITHUB");
  push("LinkedIn", career.links.linkedin, "LINKEDIN");
  push("LeetCode", career.links.leetcode, "LEETCODE");
  push("Codeforces", career.links.codeforces, "CODEFORCES");
  push("GeeksforGeeks", career.links.geeksforgeeks, "GEEKSFORGEEKS");
  push("Website", career.links.website, "WEBSITE");
  for (const item of career.links.custom) {
    out.push({ label: item.label, url: item.url, category: item.category });
  }
  return out;
}

function deterministicJdAnalysis(job: JobEntity): StrategyJdAnalysis {
  const patternSkills = extractJobRequirements(job.role, job.description);
  const extracted = extractJobDetailsFromText(job.description);
  const requiredSkills = dedupeStrings(
    [...patternSkills, ...extracted.requiredSkills],
    15,
  );
  const preferredSkills = dedupeStrings(extracted.preferredSkills ?? [], 12);

  const sentences = job.description
    .split(/[\r\n]+|(?<=[.!?])\s+/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 18 && line.length <= 220);

  const responsibilities =
    extracted.responsibilities && extracted.responsibilities.length > 0
      ? extracted.responsibilities
      : sentences.filter((line) =>
          /\b(build|design|develop|implement|maintain|collaborat|own|ship|architect|scale|test|deploy)\b/i.test(
            line,
          ),
        );

  const qualifications =
    extracted.qualifications && extracted.qualifications.length > 0
      ? extracted.qualifications
      : sentences.filter((line) =>
          /\b(degree|bachelor|master|cs|computer science|years?|experience|proficien|knowledge|familiar)/i.test(
            line,
          ),
        );

  const roleExpectations = sentences.filter((line) =>
    /\b(collaborat|deliver|design|architect|own|mentor|scale|test|deploy|improv|build)/i.test(line),
  );

  const experienceRequirements: string[] = [];
  if (job.experienceLevel) experienceRequirements.push(job.experienceLevel);
  const expMatches = job.description.match(/\b\d+\+?\s*(?:-\s*\d+\+?\s*)?years?\b[^.,;\n]*/gi);
  if (expMatches) {
    experienceRequirements.push(...expMatches.map((m) => m.trim()));
  }

  const sourceFieldsUsed = ["company", "role", "description"];
  if (job.location) sourceFieldsUsed.push("location");
  if (job.employmentType) sourceFieldsUsed.push("employmentType");
  if (job.experienceLevel) sourceFieldsUsed.push("experienceLevel");

  const summaryParts = [
    `${job.role} at ${job.company}`,
    job.location ? `(${job.location})` : null,
    requiredSkills.length > 0
      ? `focusing on ${requiredSkills.slice(0, 6).join(", ")}`
      : null,
  ].filter(Boolean);

  return {
    company: job.company,
    role: job.role,
    summary: `${summaryParts.join(" ")}.`,
    requiredSkills,
    preferredSkills,
    responsibilities: dedupeStrings(responsibilities, 8),
    experienceRequirements: dedupeStrings(experienceRequirements, 6),
    importantKeywords: dedupeStrings([...requiredSkills, ...preferredSkills], 16),
    qualifications: dedupeStrings(qualifications, 8),
    roleExpectations: dedupeStrings(roleExpectations, 8),
    sourceFieldsUsed,
    provider: "deterministic",
    fallbackUsed: false,
  };
}

export async function analyzeJobDescriptionDefault(
  job: JobEntity,
  signal?: AbortSignal,
): Promise<JdAnalyzerResult> {
  const baseline = deterministicJdAnalysis(job);
  if (!env.GEMINI_API_KEY) {
    return { analysis: baseline, tokenUsage: null, model: "deterministic-extractor" };
  }

  try {
    const model = new ChatGoogleGenerativeAI({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      temperature: 0.1,
      maxRetries: 1,
    });

    const structured = model.withStructuredOutput(aiJdStructuredSchema);
    const result = await structured.invoke(
      [
        new SystemMessage(
          "Extract structured requirements strictly from the provided job description. Never invent skills or expectations not stated in the job text.",
        ),
        new HumanMessage(
          `Company: ${job.company}\nRole: ${job.role}\nLocation: ${job.location ?? "N/A"}\nExperience Level: ${job.experienceLevel ?? "N/A"}\nDescription:\n${job.description.slice(0, 8000)}`,
        ),
      ],
      { signal },
    );

    return {
      analysis: {
        ...baseline,
        summary: result.summary,
        requiredSkills: dedupeStrings(
          result.requiredSkills.length > 0 ? result.requiredSkills : baseline.requiredSkills,
          16,
        ),
        preferredSkills: dedupeStrings(
          result.preferredSkills.length > 0 ? result.preferredSkills : baseline.preferredSkills,
          12,
        ),
        responsibilities: dedupeStrings(
          result.responsibilities.length > 0 ? result.responsibilities : baseline.responsibilities,
          8,
        ),
        experienceRequirements: dedupeStrings(
          result.experienceRequirements.length > 0
            ? result.experienceRequirements
            : baseline.experienceRequirements,
          6,
        ),
        importantKeywords: dedupeStrings(
          result.importantKeywords.length > 0
            ? result.importantKeywords
            : baseline.importantKeywords,
          18,
        ),
        qualifications: dedupeStrings(
          result.qualifications.length > 0 ? result.qualifications : baseline.qualifications,
          8,
        ),
        roleExpectations: dedupeStrings(
          result.roleExpectations.length > 0
            ? result.roleExpectations
            : baseline.roleExpectations,
          8,
        ),
        provider: "gemini",
        fallbackUsed: false,
      },
      tokenUsage: null,
      model: env.GEMINI_MODEL,
    };
  } catch {
    return {
      analysis: {
        ...baseline,
        provider: "deterministic",
        fallbackUsed: true,
      },
      tokenUsage: null,
      model: "deterministic-extractor",
    };
  }
}

export function createInitialStepMetrics(): StrategyStepMetric[] {
  return STRATEGY_STEP_ORDER.map((step) => ({
    step,
    label: STRATEGY_STEP_LABELS[step],
    status: "pending",
    startedAt: null,
    completedAt: null,
    durationMs: null,
    provider: null,
    model: null,
    retryCount: 0,
    toolCalls: [],
    message: null,
    error: null,
    tokenUsage: null,
  }));
}

function buildFollowUpPlan(
  company: string,
  role: string,
  candidateName: string,
  projectTitle: string | null,
  hasEmailReferral: boolean,
): StrategyFollowUpPlan {
  const recommendedDaysAfter = 5;
  const targetDate = new Date(Date.now() + recommendedDaysAfter * 24 * 60 * 60 * 1000);
  const recommendedDateLabel = targetDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return {
    recommendedDaysAfter,
    recommendedDateLabel,
    channel: hasEmailReferral ? "email" : "linkedin",
    triggerCondition: `If no reply after ${recommendedDaysAfter} days following initial outreach`,
    subject: `Follow-up: ${role} application at ${company}`,
    message: [
      "Hi,",
      "",
      `Following up briefly on my application for the ${role} role at ${company}.`,
      projectTitle
        ? `I remain excited about bringing my hands-on experience from ${projectTitle} to your engineering team.`
        : `I remain very interested in the ${role} role and how my background aligns with your team's goals.`,
      "",
      "Please let me know if there is any additional context I can share.",
      "",
      `Best,\n${candidateName}`,
    ].join("\n"),
    checklist: [
      "Verify recipient and CC/BCC addresses match your intended contacts.",
      "Attach or verify your latest resume link before sending.",
      `Schedule a calendar reminder for ${recommendedDateLabel} (${recommendedDaysAfter} days later).`,
    ],
  };
}

function parseStreamedEmailOutput(
  rawText: string,
  fallbackSubject: string,
  role: string,
  company: string,
): { subject: string; body: string; alternativeSubjectLines: string[] } {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        subject?: unknown;
        body?: unknown;
        alternativeSubjectLines?: unknown;
      };
      const subject =
        typeof parsed.subject === "string" && parsed.subject.trim()
          ? parsed.subject.trim()
          : fallbackSubject;
      const body =
        typeof parsed.body === "string" && parsed.body.trim()
          ? parsed.body.trim()
          : trimmed;
      const alts = Array.isArray(parsed.alternativeSubjectLines)
        ? parsed.alternativeSubjectLines.filter(
            (x): x is string => typeof x === "string" && x.trim().length > 0,
          )
        : [`${role} at ${company} — application`, `Applying for ${role} at ${company}`];
      return { subject, body, alternativeSubjectLines: alts.slice(0, 3) };
    } catch {
      // Fall through to structured text parsing.
    }
  }

  const lines = trimmed.split(/\r?\n/);
  let subject = fallbackSubject;
  let bodyStartIdx = 0;

  if (lines[0] && /^subject\s*:/i.test(lines[0])) {
    subject = lines[0].replace(/^subject\s*:/i, "").trim() || fallbackSubject;
    bodyStartIdx = 1;
    if (lines[bodyStartIdx]?.trim() === "---" || lines[bodyStartIdx]?.trim() === "") {
      bodyStartIdx += 1;
    }
  }

  const body = lines.slice(bodyStartIdx).join("\n").trim() || trimmed;
  return {
    subject,
    body,
    alternativeSubjectLines: dedupeStrings(
      [
        subject,
        `Application: ${role} at ${company}`,
        `${role} — engineering application (${company})`,
      ],
      3,
    ),
  };
}

function buildDeterministicEmailDraft(
  context: CareerContext,
  jd: StrategyJdAnalysis,
  selectedProjects: StrategyProjectSelectionItem[],
  strongSkills: string[],
  tone: OutreachTone,
  purpose: OutreachPurpose,
  fallbackReason: string | null,
): StrategyEmailDraft {
  const firstProject = selectedProjects[0];
  const skillsSnippet = strongSkills.slice(0, 4).join(", ") || "software engineering";
  const candidateName = context.candidate.name;

  const linkLines: string[] = [];
  if (context.links.resume) linkLines.push(`Resume: ${context.links.resume}`);
  if (context.links.github) linkLines.push(`GitHub: ${context.links.github}`);
  if (context.links.portfolio) linkLines.push(`Portfolio: ${context.links.portfolio}`);

  const subject = `Application: ${jd.role} — ${candidateName}`;
  const body = [
    `Hi ${jd.company} Hiring Team,`,
    "",
    `I'm applying for the ${jd.role} role at ${jd.company}. My core experience centers on ${skillsSnippet}.`,
    firstProject
      ? `Most relevantly, I built ${firstProject.title}${firstProject.matchedSkills.length > 0 ? ` using ${firstProject.matchedSkills.join(", ")}` : ""}${firstProject.liveUrl ? ` (${firstProject.liveUrl})` : ""}.`
      : context.experience[0]
        ? `In my role as ${context.experience[0].designation} at ${context.experience[0].company}, I contributed directly to production engineering workflows.`
        : "I would love to bring strong engineering ownership and fast execution to your team.",
    ...(linkLines.length > 0 ? ["", ...linkLines] : []),
    "",
    `Best regards,\n${candidateName}`,
  ].join("\n");

  return {
    subject,
    body,
    tone,
    purpose,
    keyPointsUsed: dedupeStrings(
      [
        ...strongSkills.slice(0, 4),
        ...(firstProject ? [`Project: ${firstProject.title}`] : []),
      ],
      6,
    ),
    alternativeSubjectLines: [
      subject,
      `${jd.role} at ${jd.company} — ${candidateName}`,
      `Engineering Application: ${jd.role} (${jd.company})`,
    ],
    provider: "deterministic",
    fallbackUsed: Boolean(fallbackReason),
    fallbackReason,
  };
}

export const StrategyGraphAnnotation = Annotation.Root({
  executionId: Annotation<string>(),
  userId: Annotation<string>(),
  jobId: Annotation<string>(),
  tone: Annotation<OutreachTone>(),
  purpose: Annotation<OutreachPurpose>(),
  customInstruction: Annotation<string | undefined>(),
  job: Annotation<JobEntity | null>(),
  careerContext: Annotation<CareerContext | null>(),
  jdAnalysis: Annotation<StrategyJdAnalysis | null>(),
  candidateEvidence: Annotation<StrategyCandidateEvidence | null>(),
  skillGap: Annotation<StrategySkillGap | null>(),
  projectSelection: Annotation<StrategyProjectSelectionItem[]>(),
  emailDraft: Annotation<StrategyEmailDraft | null>(),
  referrals: Annotation<StrategyReferralContact[]>(),
  followUpPlan: Annotation<StrategyFollowUpPlan | null>(),
  finalReview: Annotation<StrategyFinalReview | null>(),
  approvalInput: Annotation<ApproveStrategyRequest | null>(),
  approvalStatus: Annotation<"pending_review" | "approved" | "rejected">(),
});

export type StrategyGraphState = typeof StrategyGraphAnnotation.State;

export function createStrategyGraph(deps: StrategyGraphDeps, registry: StrategyRuntimeRegistry) {
  const checkpointer = new MemorySaver();
  const referralsService = new ReferralsService(deps.referralsRepo, defaultTesseractOcrEngine);
  const jdAnalyzer = deps.jdAnalyzer ?? analyzeJobDescriptionDefault;

  async function runTrackedStep<T>(
    executionId: string,
    step: StrategyStepName,
    options: {
      provider?: string | null;
      model?: string | null;
      toolCalls?: string[];
      maxRetries?: number;
      fn: (attempt: number) => Promise<{
        result: T;
        payload: Record<string, unknown>;
        provider?: string | null;
        model?: string | null;
        tokenUsage?: StrategyTokenUsage | null;
      }>;
    },
  ): Promise<T> {
    const hooks = registry.getHooks(executionId);
    const maxRetries = options.maxRetries ?? 1;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const startedAtDate = new Date();
      const startedAt = startedAtDate.toISOString();
      await hooks?.updateStepMetric(step, {
        status: "running",
        startedAt,
        provider: options.provider ?? null,
        model: options.model ?? null,
        retryCount: attempt,
        toolCalls: options.toolCalls ?? [],
        error: null,
        message: attempt > 0 ? `Retrying step (attempt ${attempt + 1})...` : null,
      });

      hooks?.emit({
        type: "step_started",
        executionId,
        step,
        label: STRATEGY_STEP_LABELS[step],
        provider: options.provider ?? null,
        retryCount: attempt,
        timestamp: startedAt,
      });

      try {
        const out = await options.fn(attempt);
        const completedAtDate = new Date();
        const completedAt = completedAtDate.toISOString();
        const durationMs = Math.max(0, completedAtDate.getTime() - startedAtDate.getTime());

        await hooks?.updateStepMetric(step, {
          status: "completed",
          completedAt,
          durationMs,
          provider: out.provider ?? options.provider ?? null,
          model: out.model ?? options.model ?? null,
          retryCount: attempt,
          toolCalls: options.toolCalls ?? [],
          error: null,
          message: "Completed",
          tokenUsage: out.tokenUsage ?? null,
        });

        hooks?.emit({
          type: "step_completed",
          executionId,
          step,
          status: "completed",
          durationMs,
          provider: out.provider ?? options.provider ?? null,
          model: out.model ?? options.model ?? null,
          tokenUsage: out.tokenUsage ?? null,
          payload: out.payload,
          timestamp: completedAt,
        });

        return out.result;
      } catch (err) {
        lastError = err;
        const message = err instanceof Error ? err.message : "Step execution failed";
        const recoverable =
          attempt < maxRetries && !(err instanceof AppError && err.statusCode < 500);

        await hooks?.updateStepMetric(step, {
          status: recoverable ? "running" : "failed",
          retryCount: attempt,
          error: message,
        });

        hooks?.emit({
          type: "step_failed",
          executionId,
          step,
          error: message,
          recoverable,
          retryCount: attempt,
          timestamp: new Date().toISOString(),
        });

        if (!recoverable) {
          throw err;
        }

        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }

    throw lastError;
  }

  const jdAnalysisNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const analysisResult = await runTrackedStep(state.executionId, "jd_analysis", {
      provider: env.GEMINI_API_KEY ? "gemini" : "deterministic",
      toolCalls: ["jobsRepo.findById", "analyzeJobDescription"],
      fn: async () => {
        const job = state.job ?? (await deps.jobsRepo.findById(state.userId, state.jobId));
        if (!job) {
          throw new AppError(404, "JOB_NOT_FOUND", "Selected job application was not found");
        }
        hooks?.emit({
          type: "step_progress",
          executionId: state.executionId,
          step: "jd_analysis",
          message: `Extracting skills and requirements for ${job.role} at ${job.company}`,
          toolCall: "analyzeJobDescription",
          timestamp: new Date().toISOString(),
        });

        const { analysis, tokenUsage, model } = await jdAnalyzer(job, hooks?.signal);
        await hooks?.persistPartialSnapshot({ jdAnalysis: analysis });
        return {
          result: { job, analysis },
          provider: analysis.provider,
          model,
          tokenUsage,
          payload: { jdAnalysis: analysis },
        };
      },
    });

    return {
      job: analysisResult.job,
      jdAnalysis: analysisResult.analysis,
    };
  };

  const candidateEvidenceNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const out = await runTrackedStep(state.executionId, "candidate_evidence", {
      provider: "postgresql",
      model: "prisma-career-profile",
      toolCalls: ["retrieveUserOutreachEntities", "extractQuantifiedAchievements"],
      fn: async () => {
        const job = state.job;
        const retrieved = await retrieveUserOutreachEntities(
          state.userId,
          {
            channel: "email",
            purpose: state.purpose,
            tone: state.tone,
            action: "generate",
            jobId: state.jobId,
            companyName: job?.company,
            roleTitle: job?.role,
          },
          deps.profileRepo,
          deps.referralsRepo,
          deps.jobsRepo,
        );

        const career = retrieved.career;
        const quantifiedAchievements = extractQuantifiedAchievements(career, 4);
        const evidence: StrategyCandidateEvidence = {
          skills: career.skills.map((s) => s.name),
          experiences: career.experience.map((exp, idx) => ({
            id: `exp_${idx + 1}`,
            role: exp.designation,
            company: exp.company,
            duration: null,
            matchedHighlights: exp.description
              .split(/\r?\n|(?<=[.!?])\s+/)
              .map((line) => line.replace(/^[-*•\s]+/, "").trim())
              .filter(Boolean)
              .slice(0, 3),
          })),
          projects: career.projects.map((p, idx) => ({
            id: `proj_${idx + 1}`,
            title: p.name,
            techStack: p.technologies,
            description: p.description,
            liveUrl: p.projectUrl,
            githubUrl: p.githubUrl,
          })),
          education: career.education.map((edu) => ({
            degree: edu.degree,
            institution: edu.institution,
            year: edu.endDate ? String(edu.endDate).slice(0, 4) : null,
          })),
          quantifiedAchievements,
          hasResume: Boolean(career.links.resume),
          relevantLinks: collectCandidateLinks(career).slice(0, 6),
        };

        await hooks?.persistPartialSnapshot({ candidateEvidence: evidence });
        return {
          result: { career, evidence },
          payload: { candidateEvidence: evidence },
        };
      },
    });

    return {
      careerContext: out.career,
      candidateEvidence: out.evidence,
    };
  };

  const skillGapAnalysisNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const skillGap = await runTrackedStep(state.executionId, "skill_gap_analysis", {
      provider: "deterministic",
      model: "mitraa-match-analyzer",
      toolCalls: ["buildRelevanceMap", "analyzeJobToProfileMatch"],
      fn: async () => {
        const career = state.careerContext;
        const job = state.job;
        const jd = state.jdAnalysis;
        if (!career || !job || !jd) {
          throw new Error("Missing job description or candidate evidence for gap analysis");
        }

        const requirements = dedupeStrings(
          [...jd.requiredSkills, ...extractJobRequirements(job.role, job.description)],
          15,
        );
        const relevanceMap = buildRelevanceMap(requirements, career);
        const rankedProjects = rankProjectsForRole(
          career,
          job.role,
          job.description,
          state.purpose,
          state.customInstruction,
          3,
        );
        const matchReport = analyzeJobToProfileMatch({
          roleTitle: job.role,
          requirements,
          relevanceMap,
          rankedProjects,
          career,
        });

        const evidencePool = [
          ...career.skills.map((s) => s.name),
          ...career.projects.flatMap((p) => [p.name, ...p.technologies, p.description]),
          ...career.experience.flatMap((e) => [e.designation, e.description]),
          career.verifiedCorpusText,
        ].map((s) => s.toLowerCase());

        const strongMatches = matchReport.matchedSkills.map((skill) => {
          const item = relevanceMap.find((r) => r.requirement === skill);
          return {
            skill,
            evidence: item?.evidence ?? "Verified in candidate profile",
          };
        });

        const partialMatches: StrategySkillGap["partialMatches"] = [];
        const missingRequirements: StrategySkillGap["missingRequirements"] = [];

        for (const missing of matchReport.gaps) {
          const tokens = missing
            .toLowerCase()
            .split(/[^a-z0-9+#.]+/)
            .filter((t) => t.length >= 3);
          const relatedToken = tokens.find((token) =>
            evidencePool.some((item) => item.includes(token)),
          );
          if (relatedToken && tokens.length > 1) {
            partialMatches.push({
              skill: missing,
              relatedEvidence: `Related background includes "${relatedToken}"`,
              gapNote: `Explicit "${missing}" depth is only partially evidenced in profile.`,
            });
          } else {
            missingRequirements.push({
              requirement: missing,
              evidenceStatus: "missing_evidence",
              recommendation: `No verified profile evidence for "${missing}". Do not claim it unless added to your resume/projects.`,
            });
          }
        }

        const totalConsidered =
          strongMatches.length + partialMatches.length + missingRequirements.length;
        const matchRatio =
          totalConsidered > 0
            ? Number(
                ((strongMatches.length + partialMatches.length * 0.5) / totalConsidered).toFixed(2),
              )
            : 0.75;

        const readinessSummary =
          strongMatches.length > 0
            ? `${strongMatches.length} verified strong matches${partialMatches.length > 0 ? `, ${partialMatches.length} partial` : ""}, and ${missingRequirements.length} missing requirement${missingRequirements.length === 1 ? "" : "s"}.`
            : "Limited overlap detected in stored profile — consider emphasizing adjacent engineering projects.";

        const gapResult: StrategySkillGap = {
          strongMatches,
          partialMatches,
          missingRequirements,
          matchRatio,
          readinessSummary,
        };

        await hooks?.persistPartialSnapshot({ skillGap: gapResult });
        return {
          result: gapResult,
          payload: { skillGap: gapResult },
        };
      },
    });

    return { skillGap };
  };

  const projectSelectionNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const selectedProjects = await runTrackedStep(state.executionId, "project_selection", {
      provider: "deterministic",
      model: "mitraa-project-ranker",
      toolCalls: ["rankProjectsForRole"],
      fn: async () => {
        const career = state.careerContext;
        const job = state.job;
        const jd = state.jdAnalysis;
        if (!career || !job) {
          throw new Error("Missing context for project selection");
        }

        const ranked = rankProjectsForRole(
          career,
          job.role,
          job.description,
          state.purpose,
          state.customInstruction,
          3,
        );

        const reqSkills = dedupeStrings(
          [...(jd?.requiredSkills ?? []), ...extractJobRequirements(job.role, job.description)],
          12,
        );

        const mapped: StrategyProjectSelectionItem[] = ranked.map((project, index) => {
          const projectCorpus = `${project.name} ${project.description} ${project.technologies.join(" ")}`.toLowerCase();
          const matchedSkills = reqSkills.filter((skill) =>
            projectCorpus.includes(skill.toLowerCase()),
          );
          const bullets = project.description
            .split(/\r?\n|(?<=[.!?])\s+/)
            .map((line) => line.replace(/^[-*•\s]+/, "").trim())
            .filter(Boolean)
            .slice(0, 2);

          return {
            projectId: `proj_${index + 1}`,
            title: project.name,
            score: Math.max(10, (matchedSkills.length + 1) * 20 - index * 5),
            matchedSkills,
            reason:
              matchedSkills.length > 0
                ? `Matches ${matchedSkills.join(", ")} required by the role`
                : "Demonstrates end-to-end engineering ownership and delivery",
            suggestedBullets: bullets,
            liveUrl: project.projectUrl,
            githubUrl: project.githubUrl,
          };
        });

        await hooks?.persistPartialSnapshot({ projectSelection: mapped });
        return {
          result: mapped,
          payload: { projectSelection: mapped },
        };
      },
    });

    return { projectSelection: selectedProjects };
  };

  const emailGenerationNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const emailDraft = await runTrackedStep(state.executionId, "email_generation", {
      provider: env.HF_TOKEN ? "qwen" : env.GEMINI_API_KEY ? "gemini" : "deterministic",
      toolCalls: ["emailStreamer.streamEmail", "selectRelevantLinks"],
      fn: async () => {
        const career = state.careerContext;
        const jd = state.jdAnalysis;
        const skillGap = state.skillGap;
        const job = state.job;
        if (!career || !jd || !job) {
          throw new Error("Missing JD analysis or candidate evidence for email generation");
        }

        const strongSkills =
          skillGap?.strongMatches.map((m) => m.skill) ??
          career.skills.map((s) => s.name).slice(0, 5);
        const rankedProjects = rankProjectsForRole(
          career,
          job.role,
          job.description,
          state.purpose,
          state.customInstruction,
          3,
        );
        const links = selectRelevantLinks(
          career,
          job.role,
          jd.requiredSkills,
          rankedProjects,
          state.purpose,
        );
        const topProjects = state.projectSelection.slice(0, 2);

        const systemPrompt = [
          "You are Mitraa's expert software-engineering career writer.",
          "Write a concise, genuine, high-signal job application email grounded STRICTLY in the verified candidate evidence below.",
          "CRITICAL RULES:",
          "- Never invent projects, employers, skills, metrics, links, or recipient names.",
          "- Only reference skills and projects explicitly listed in VERIFIED EVIDENCE.",
          "- Keep body under 175 words, clear and human.",
          "- Output EXACTLY in this format with no markdown fences and no commentary:",
          "SUBJECT: <subject line>",
          "---",
          "<email body>",
        ].join("\n");

        const userPrompt = [
          `Target Company: ${jd.company}`,
          `Target Role: ${jd.role}`,
          `Purpose: ${state.purpose}`,
          `Tone: ${state.tone}`,
          state.customInstruction ? `Custom User Instruction: ${state.customInstruction}` : null,
          "",
          "VERIFIED CANDIDATE EVIDENCE:",
          `Candidate Name: ${career.candidate.name}`,
          `Verified Strong Skill Matches: ${strongSkills.join(", ") || "None"}`,
          `Top Relevant Projects:`,
          ...(topProjects.length > 0
            ? topProjects.map(
                (p) =>
                  `- ${p.title} (matched: ${p.matchedSkills.join(", ") || "general engineering"})${p.liveUrl ? ` | Live: ${p.liveUrl}` : ""}${p.githubUrl ? ` | GitHub: ${p.githubUrl}` : ""}`,
              )
            : ["- No stored projects"]),
          `Relevant Experience:`,
          ...(career.experience.length > 0
            ? career.experience.slice(0, 2).map((e) => `- ${e.designation} at ${e.company}`)
            : ["- No formal experience listed"]),
          `Verified Links:`,
          ...(links.length > 0 ? links.map((l) => `- ${l.label}: ${l.url}`) : ["- None"]),
        ]
          .filter((line): line is string => line !== null)
          .join("\n");

        let draft: StrategyEmailDraft;
        let modelName = "deterministic-template";
        let tokenUsage: StrategyTokenUsage | null = null;

        try {
          let streamedSubject = "";
          let streamedBody = "";
          const streamResult = await deps.emailStreamer.streamEmail({
            systemPrompt,
            userPrompt,
            signal: hooks?.signal,
            onDelta: (_delta, accumulated, provider) => {
              const separatorIdx = accumulated.indexOf("---");
              if (separatorIdx === -1) {
                const subjectMatch = accumulated.match(/^subject\s*:\s*(.*)$/im);
                const nextSub = subjectMatch?.[1]?.trimStart() ?? "";
                if (nextSub.length > streamedSubject.length) {
                  const subDelta = nextSub.slice(streamedSubject.length);
                  streamedSubject = nextSub;
                  hooks?.emit({
                    type: "content_delta",
                    executionId: state.executionId,
                    step: "email_generation",
                    field: "email_subject",
                    delta: subDelta,
                    accumulated: streamedSubject,
                    provider,
                    timestamp: new Date().toISOString(),
                  });
                }
                return;
              }

              const subjectHeader = accumulated
                .slice(0, separatorIdx)
                .replace(/^subject\s*:/i, "")
                .trim();
              if (subjectHeader.length > streamedSubject.length) {
                const subDelta = subjectHeader.slice(streamedSubject.length);
                streamedSubject = subjectHeader;
                hooks?.emit({
                  type: "content_delta",
                  executionId: state.executionId,
                  step: "email_generation",
                  field: "email_subject",
                  delta: subDelta,
                  accumulated: streamedSubject,
                  provider,
                  timestamp: new Date().toISOString(),
                });
              }

              const bodyChunk = accumulated.slice(separatorIdx + 3).replace(/^\r?\n+/, "");
              if (bodyChunk.length > streamedBody.length) {
                const bodyDelta = bodyChunk.slice(streamedBody.length);
                streamedBody = bodyChunk;
                hooks?.emit({
                  type: "content_delta",
                  executionId: state.executionId,
                  step: "email_generation",
                  field: "email_body",
                  delta: bodyDelta,
                  accumulated: streamedBody,
                  provider,
                  timestamp: new Date().toISOString(),
                });
              }
            },
          });

          const parsed = parseStreamedEmailOutput(
            streamResult.rawText,
            `Application: ${jd.role} — ${career.candidate.name}`,
            jd.role,
            jd.company,
          );

          draft = {
            subject: parsed.subject,
            body: parsed.body,
            tone: state.tone,
            purpose: state.purpose,
            keyPointsUsed: dedupeStrings(
              [...strongSkills.slice(0, 4), ...topProjects.map((p) => p.title)],
              6,
            ),
            alternativeSubjectLines: parsed.alternativeSubjectLines,
            provider: streamResult.provider,
            fallbackUsed: streamResult.fallbackUsed,
            fallbackReason: streamResult.fallbackReason,
          };
          modelName = streamResult.model;
          tokenUsage = streamResult.tokenUsage;
        } catch (err) {
          if (hooks?.signal?.aborted) {
            throw err;
          }
          const reason = err instanceof Error ? err.message : "provider_error";
          draft = buildDeterministicEmailDraft(
            career,
            jd,
            topProjects,
            strongSkills,
            state.tone,
            state.purpose,
            reason,
          );
          hooks?.emit({
            type: "content_delta",
            executionId: state.executionId,
            step: "email_generation",
            field: "email_body",
            delta: draft.body,
            accumulated: draft.body,
            provider: "deterministic",
            timestamp: new Date().toISOString(),
          });
        }

        await hooks?.persistPartialSnapshot({ emailDraft: draft });
        return {
          result: draft,
          provider: draft.provider,
          model: modelName,
          tokenUsage,
          payload: { emailDraft: draft },
        };
      },
    });

    return { emailDraft };
  };

  const referralDiscoveryNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    try {
      const referrals = await runTrackedStep(state.executionId, "referral_discovery", {
        provider: "postgresql",
        model: "referrals-matcher",
        toolCalls: ["referralsService.suggestMatches"],
        fn: async () => {
          const company = state.job?.company ?? state.jdAnalysis?.company ?? "";
          const role = state.job?.role ?? state.jdAnalysis?.role;
          const suggested = company
            ? await referralsService.suggestMatches(state.userId, { company, role, limit: 8 })
            : { company: "", suggestions: [], total: 0 };

          let firstEmailAssigned = false;
          const contacts: StrategyReferralContact[] = suggested.suggestions.map((item) => {
            const hasEmail = Boolean(item.email && item.email.trim().length > 0);
            let defaultPlacement: "to" | "cc" | "none" = "none";
            if (hasEmail) {
              if (!firstEmailAssigned) {
                defaultPlacement = "to";
                firstEmailAssigned = true;
              } else {
                defaultPlacement = "cc";
              }
            }
            return {
              id: item.id,
              name: item.name,
              company: item.company,
              designation: item.designation,
              email: item.email,
              linkedinUrl: item.linkedinUrl,
              relationship: item.notes ?? null,
              matchReason:
                item.matchReasons[0] ??
                (item.matchType === "exact_company"
                  ? `Exact company match at ${item.company}`
                  : `Company keyword match (${item.company})`),
              matchPriority:
                item.matchType === "exact_company" ? "exact_company" : "company_keyword",
              defaultPlacement,
            };
          });

          await hooks?.persistPartialSnapshot({ referrals: contacts });
          return {
            result: contacts,
            payload: { referrals: contacts },
          };
        },
      });

      return { referrals };
    } catch {
      // Referral discovery failure must never block email generation or final strategy assembly.
      await hooks?.persistPartialSnapshot({ referrals: [] });
      return { referrals: [] };
    }
  };

  const followUpPlanningNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const followUpPlan = await runTrackedStep(state.executionId, "follow_up_planning", {
      provider: "deterministic",
      model: "mitraa-cadence-planner",
      toolCalls: ["buildFollowUpPlan"],
      fn: async () => {
        const company = state.job?.company ?? state.jdAnalysis?.company ?? "Company";
        const role = state.job?.role ?? state.jdAnalysis?.role ?? "Role";
        const candidateName = state.careerContext?.candidate.name ?? "Candidate";
        const topProjectTitle = state.projectSelection[0]?.title ?? null;
        const hasEmailReferral = state.referrals.some((r) => Boolean(r.email));

        const plan = buildFollowUpPlan(
          company,
          role,
          candidateName,
          topProjectTitle,
          hasEmailReferral,
        );

        await hooks?.persistPartialSnapshot({ followUpPlan: plan });
        return {
          result: plan,
          payload: { followUpPlan: plan },
        };
      },
    });

    return { followUpPlan };
  };

  const finalReviewNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const finalReview = await runTrackedStep(state.executionId, "final_review", {
      provider: "deterministic",
      model: "mitraa-factuality-guard",
      toolCalls: ["collectFactualityWarnings"],
      fn: async () => {
        const emailDraft = state.emailDraft;
        if (!emailDraft) {
          throw new Error("Cannot assemble final review without email draft");
        }

        const primaryReferral = state.referrals.find((r) => r.defaultPlacement === "to" && r.email);
        const ccReferrals = state.referrals
          .filter((r) => r.defaultPlacement === "cc" && r.email)
          .map((r) => r.email!)
          .filter(Boolean);

        const warnings = state.careerContext
          ? collectFactualityWarnings({
              alternatives: [
                {
                  id: "strategy-draft",
                  style: "concise",
                  label: "Strategy Draft",
                  subject: emailDraft.subject,
                  body: emailDraft.body,
                  wordCount: emailDraft.body.trim().split(/\s+/).filter(Boolean).length,
                },
              ],
              verifiedCorpusText: state.careerContext.verifiedCorpusText,
              candidateName: state.careerContext.candidate.name,
              companyName: state.job?.company ?? state.jdAnalysis?.company,
            })
          : [];

        const recommendedStatus: JobStatus =
          state.job && state.job.status !== "SAVED" ? state.job.status : "READY_TO_APPLY";

        const review: StrategyFinalReview = {
          recipientEmail: primaryReferral?.email ?? "",
          ccEmails: ccReferrals,
          bccEmails: [],
          subject: emailDraft.subject,
          body: emailDraft.body,
          selectedReferralIds: state.referrals
            .filter((r) => r.defaultPlacement !== "none")
            .map((r) => r.id),
          recommendedApplicationStatus: recommendedStatus,
          approvalStatus: "pending_review",
          reviewerNotes: null,
          approvedAt: null,
          factualityWarnings: warnings,
        };

        await hooks?.persistPartialSnapshot({ finalReview: review });
        return {
          result: review,
          payload: { finalReview: review },
        };
      },
    });

    return { finalReview };
  };

  const humanApprovalNode = async (state: StrategyGraphState) => {
    const hooks = registry.getHooks(state.executionId);
    const startedAt = new Date().toISOString();

    await hooks?.updateStepMetric("human_approval", {
      status: "waiting_approval",
      startedAt,
      message: "Paused for human review & explicit approval",
    });

    const approvalDecision = interrupt<
      { executionId: string; finalReview: StrategyFinalReview | null },
      ApproveStrategyRequest
    >({
      executionId: state.executionId,
      finalReview: state.finalReview,
    });

    const completedAtDate = new Date();
    const completedAt = completedAtDate.toISOString();
    const baseReview = state.finalReview;
    const isApproved = approvalDecision.decision === "approve";

    const updatedReview: StrategyFinalReview | null = baseReview
      ? {
          ...baseReview,
          recipientEmail:
            approvalDecision.recipientEmail !== undefined
              ? approvalDecision.recipientEmail
              : baseReview.recipientEmail,
          ccEmails: approvalDecision.ccEmails ?? baseReview.ccEmails,
          bccEmails: approvalDecision.bccEmails ?? baseReview.bccEmails,
          subject: approvalDecision.subject ?? baseReview.subject,
          body: approvalDecision.body ?? baseReview.body,
          selectedReferralIds:
            approvalDecision.selectedReferralIds ?? baseReview.selectedReferralIds,
          recommendedApplicationStatus:
            approvalDecision.updateJobStatus ?? baseReview.recommendedApplicationStatus,
          approvalStatus: isApproved ? "approved" : "rejected",
          reviewerNotes: approvalDecision.reviewerNotes ?? baseReview.reviewerNotes,
          approvedAt: isApproved ? completedAt : null,
        }
      : null;

    await hooks?.updateStepMetric("human_approval", {
      status: "completed",
      completedAt,
      durationMs: 0,
      message: isApproved ? "Approved by user" : "Rejected by user",
    });

    return {
      finalReview: updatedReview,
      approvalInput: approvalDecision,
      approvalStatus: isApproved ? ("approved" as const) : ("rejected" as const),
    };
  };

  const graph = new StateGraph(StrategyGraphAnnotation)
    .addNode("jd_analysis", jdAnalysisNode)
    .addNode("candidate_evidence", candidateEvidenceNode)
    .addNode("skill_gap_analysis", skillGapAnalysisNode)
    .addNode("project_selection", projectSelectionNode)
    .addNode("email_generation", emailGenerationNode)
    .addNode("referral_discovery", referralDiscoveryNode)
    .addNode("follow_up_planning", followUpPlanningNode)
    .addNode("final_review", finalReviewNode)
    .addNode("human_approval", humanApprovalNode)
    .addEdge(START, "jd_analysis")
    .addEdge("jd_analysis", "candidate_evidence")
    .addEdge("candidate_evidence", "skill_gap_analysis")
    .addEdge("skill_gap_analysis", "project_selection")
    .addEdge("project_selection", "email_generation")
    .addEdge("project_selection", "referral_discovery")
    .addEdge("email_generation", "follow_up_planning")
    .addEdge("referral_discovery", "follow_up_planning")
    .addEdge("follow_up_planning", "final_review")
    .addEdge("final_review", "human_approval")
    .addEdge("human_approval", END)
    .compile({ checkpointer });

  return {
    graph,
    checkpointer,
    isInterrupted,
    Command,
  };
}
