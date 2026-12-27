import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type {
  GenerateOutreachRequest,
  GenerateOutreachResponse,
  OutreachAlternativeDTO,
} from "@applyflow/shared";
import { env } from "../../config/env.js";
import type {
  JobEntity,
  JobsRepository,
  ProfileRepository,
  ReferralContactEntity,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import {
  buildOutreachSystemPrompt,
  buildOutreachUserPrompt,
  type OutreachPromptContext,
} from "./outreach.prompts.js";
import { parseRawOutreachJson, validateOutreachAlternatives } from "./outreach.validator.js";

export type OutreachLlmRunner = (input: {
  systemPrompt: string;
  userPrompt: string;
}) => Promise<string>;

export function createDefaultGeminiOutreachRunner(
  apiKey: string = env.GEMINI_API_KEY,
  modelName: string = env.GEMINI_MODEL,
): OutreachLlmRunner {
  return async ({ systemPrompt, userPrompt }) => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      throw new AppError(
        503,
        "AI_NOT_CONFIGURED",
        "AI outreach generation is currently unavailable. You can still edit and use starter templates.",
      );
    }

    const model = new ChatGoogleGenerativeAI({
      apiKey: trimmedKey,
      model: modelName,
      temperature: 0.7,
    });

    try {
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(userPrompt),
      ]);
      const content = response.content;
      if (typeof content === "string") return content;
      if (Array.isArray(content)) {
        return content
          .map((part) => (typeof part === "string" ? part : "text" in part ? String(part.text) : ""))
          .join("");
      }
      return "";
    } catch (error) {
      console.error(
        "[outreach.ai] generation_failed reason=",
        error instanceof Error ? error.name : "UnknownError",
      );
      throw new AppError(
        502,
        "AI_GENERATION_FAILED",
        "Unable to generate outreach suggestions right now. Please try again.",
      );
    }
  };
}

function tokenizeKeywords(text: string): Set<string> {
  const stopWords = new Set([
    "the",
    "and",
    "for",
    "with",
    "using",
    "from",
    "that",
    "this",
    "role",
    "team",
    "work",
    "will",
    "have",
    "your",
    "our",
  ]);
  return new Set(
    (text.toLowerCase().match(/[a-z0-9.+#-]{2,}/g) ?? []).filter((w) => !stopWords.has(w)),
  );
}

function scoreOverlap(text: string, targetKeywords: Set<string>): number {
  if (targetKeywords.size === 0) return 0;
  let score = 0;
  const lower = text.toLowerCase();
  for (const kw of targetKeywords) {
    if (lower.includes(kw)) score += 1;
  }
  return score;
}

function truncateText(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trim()}…`;
}

const OutreachState = Annotation.Root({
  userId: Annotation<string>(),
  request: Annotation<GenerateOutreachRequest>(),
  contact: Annotation<ReferralContactEntity | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  job: Annotation<JobEntity | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  context: Annotation<OutreachPromptContext | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  systemPrompt: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  userPrompt: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  rawOutput: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  alternatives: Annotation<OutreachAlternativeDTO[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
});

export class OutreachService {
  constructor(
    private readonly profileRepo: ProfileRepository,
    private readonly referralsRepo: ReferralsRepository,
    private readonly jobsRepo: JobsRepository,
    private readonly llmRunner: OutreachLlmRunner = createDefaultGeminiOutreachRunner(),
  ) {}

  async generateOutreach(
    userId: string,
    input: GenerateOutreachRequest,
  ): Promise<GenerateOutreachResponse> {
    const graph = new StateGraph(OutreachState)
      .addNode("loadContext", async (state) => {
        const contact = await this.referralsRepo.findById(state.userId, state.request.contactId);
        if (!contact) {
          throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found.");
        }

        let job: JobEntity | null = null;
        if (state.request.jobId) {
          job = await this.jobsRepo.findById(state.userId, state.request.jobId);
          if (!job) {
            throw new AppError(404, "JOB_NOT_FOUND", "Selected job not found.");
          }
        } else {
          const matched = await this.jobsRepo.list(state.userId, {
            page: 1,
            limit: 5,
            search: contact.company,
            sort: "newest",
          });
          job =
            matched.jobs.find(
              (j) => j.company.toLowerCase() === contact.company.toLowerCase(),
            ) ?? null;
        }

        const fullProfile = await this.profileRepo.getFullProfile(state.userId);
        if (!fullProfile) {
          throw new AppError(404, "USER_NOT_FOUND", "User account was not found.");
        }

        const roleKeywords = tokenizeKeywords(
          `${job?.role ?? ""} ${job?.description ?? ""} ${state.request.customInstruction ?? ""}`,
        );

        const rankedSkills = [...fullProfile.skills]
          .sort((a, b) => scoreOverlap(b.name, roleKeywords) - scoreOverlap(a.name, roleKeywords))
          .slice(0, 10)
          .map((s) => s.name);

        const rankedProjects = [...fullProfile.projects]
          .sort(
            (a, b) =>
              scoreOverlap(`${b.name} ${b.description} ${b.technologies.join(" ")}`, roleKeywords) -
              scoreOverlap(`${a.name} ${a.description} ${a.technologies.join(" ")}`, roleKeywords),
          )
          .slice(0, 3)
          .map((p) => ({
            name: p.name,
            description: truncateText(p.description, 240),
            technologies: p.technologies.slice(0, 8),
            githubUrl: p.githubUrl,
            projectUrl: p.projectUrl,
          }));

        const relevantExperience = [...fullProfile.experience]
          .sort(
            (a, b) =>
              scoreOverlap(`${b.designation} ${b.company} ${b.description}`, roleKeywords) -
              scoreOverlap(`${a.designation} ${a.company} ${a.description}`, roleKeywords),
          )
          .slice(0, 2)
          .map((e) => ({
            company: e.company,
            designation: e.designation,
            summary: truncateText(e.description, 220),
          }));

        const education = fullProfile.education.slice(0, 2).map((ed) => {
          const degreePart = [ed.degree, ed.fieldOfStudy].filter(Boolean).join(" in ");
          return degreePart ? `${degreePart} — ${ed.institution}` : ed.institution;
        });

        const portfolioLinks = fullProfile.media
          .filter((m) => m.type === "INTRO_VIDEO" || m.type === "PROJECT_VIDEO")
          .slice(0, 2)
          .map((m) => `${m.title}: ${m.mediaUrl}`);

        const context: OutreachPromptContext = {
          channel: state.request.channel,
          mode: state.request.mode,
          candidateName: fullProfile.user.name,
          education,
          summary: truncateText(fullProfile.profile?.summary ?? "", 320),
          relevantSkills: rankedSkills,
          relevantExperience,
          relevantProjects: rankedProjects,
          portfolioLinks,
          targetCompany: contact.company,
          targetRole: job?.role ?? null,
          jobDescriptionExcerpt: job?.description ? truncateText(job.description, 450) : null,
          contactName: contact.name,
          contactDesignation: contact.designation,
          contactNotes: contact.notes ? truncateText(contact.notes, 220) : null,
          customInstruction: state.request.customInstruction?.trim() || null,
        };

        return { contact, job, context };
      })
      .addNode("buildPrompt", async (state) => {
        if (!state.context) {
          throw new AppError(500, "INTERNAL_SERVER_ERROR", "Unable to prepare outreach context.");
        }
        return {
          systemPrompt: buildOutreachSystemPrompt(state.request.channel),
          userPrompt: buildOutreachUserPrompt(state.context),
        };
      })
      .addNode("generateDrafts", async (state) => {
        const rawOutput = await this.llmRunner({
          systemPrompt: state.systemPrompt,
          userPrompt: state.userPrompt,
        });
        return { rawOutput };
      })
      .addNode("validateDrafts", async (state) => {
        const parsed = parseRawOutreachJson(state.rawOutput);
        const alternatives = validateOutreachAlternatives(parsed, state.request.channel);
        return { alternatives };
      })
      .addEdge(START, "loadContext")
      .addEdge("loadContext", "buildPrompt")
      .addEdge("buildPrompt", "generateDrafts")
      .addEdge("generateDrafts", "validateDrafts")
      .addEdge("validateDrafts", END)
      .compile();

    const finalState = await graph.invoke({
      userId,
      request: input,
    });

    console.info(
      `[outreach.ai] generated channel=${input.channel} mode=${input.mode} alternatives=${finalState.alternatives.length}`,
    );

    return {
      channel: input.channel,
      mode: input.mode,
      alternatives: finalState.alternatives,
      contextSummary: {
        company: finalState.context?.targetCompany ?? "",
        role: finalState.context?.targetRole ?? null,
        usedProjects: finalState.context?.relevantProjects.map((p) => p.name) ?? [],
        usedSkills: finalState.context?.relevantSkills ?? [],
      },
    };
  }
}
