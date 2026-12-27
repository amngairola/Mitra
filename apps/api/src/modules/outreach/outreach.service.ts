import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type {
  GenerateOutreachRequest,
  GenerateOutreachResponse,
  OutreachAlternativeDTO,
  OutreachMode,
  OutreachPurpose,
  OutreachRelevanceItemDTO,
  OutreachSelectedLinkDTO,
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
  buildRelevanceMap,
  extractJobRequirements,
  rankProjectsForRole,
  selectRelevantLinks,
} from "./outreach.analyzer.js";
import { resolveMode, resolvePurpose, retrieveUserOutreachEntities } from "./outreach.context.js";
import { selectAndBuildPrompt } from "./outreach.prompts.js";
import type { CareerContext, OutreachContext } from "./outreach.types.js";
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
      temperature: 0.65,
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
        `[outreach.ai] generation_failed reason=${error instanceof Error ? error.name : "UnknownError"}`,
      );
      throw new AppError(
        502,
        "AI_GENERATION_FAILED",
        "Unable to generate outreach suggestions right now. Please try again.",
      );
    }
  };
}

const OutreachState = Annotation.Root({
  userId: Annotation<string>(),
  request: Annotation<GenerateOutreachRequest>(),
  purpose: Annotation<OutreachPurpose>({
    reducer: (_prev, next) => next,
    default: () => "startup_cold_email",
  }),
  mode: Annotation<OutreachMode>({
    reducer: (_prev, next) => next,
    default: () => "project_focused",
  }),
  career: Annotation<CareerContext | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  contact: Annotation<ReferralContactEntity | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  job: Annotation<JobEntity | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  companyName: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  roleTitle: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  requirements: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  relevanceMap: Annotation<OutreachRelevanceItemDTO[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  rankedProjects: Annotation<CareerContext["projects"]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  rankedExperience: Annotation<CareerContext["experience"]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  rankedSkills: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  selectedLinks: Annotation<OutreachSelectedLinkDTO[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  missingProfileHints: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function skillMatchesRequirements(skillName: string, reqLower: string[]): boolean {
  const skill = skillName.trim().toLowerCase();
  if (!skill) return false;
  return reqLower.some((req) => {
    if (req === skill) return true;
    if (skill.length >= 3 && req.includes(skill)) return true;
    const firstToken = req.split(/[^a-z0-9.+#-]+/).find((t) => t.length >= 2);
    if (!firstToken) return false;
    return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(firstToken)}(?:$|[^a-z0-9])`, "i").test(
      skill,
    );
  });
}

export class OutreachService {
  private readonly compiledGraph;

  constructor(
    private readonly profileRepo: ProfileRepository,
    private readonly referralsRepo: ReferralsRepository,
    private readonly jobsRepo: JobsRepository,
    private readonly llmRunner: OutreachLlmRunner = createDefaultGeminiOutreachRunner(),
  ) {
    this.compiledGraph = new StateGraph(OutreachState)
      .addNode("retrieveCareer", async (state) => {
        const loaded = await retrieveUserOutreachEntities(
          state.userId,
          state.request,
          this.profileRepo,
          this.referralsRepo,
          this.jobsRepo,
        );
        return {
          career: loaded.career,
          contact: loaded.contact,
          job: loaded.job,
          companyName: loaded.companyName || "your team",
          roleTitle: loaded.roleTitle,
          missingProfileHints: loaded.missingProfileHints,
        };
      })
      .addNode("analyzeJob", async (state) => {
        if (!state.career) {
          throw new AppError(500, "INTERNAL_SERVER_ERROR", "Career context unavailable.");
        }
        const requirements = extractJobRequirements(
          state.roleTitle,
          state.job?.description,
          state.request.customInstruction,
        );
        const relevanceMap = buildRelevanceMap(requirements, state.career);
        return { requirements, relevanceMap };
      })
      .addNode("rankEvidenceAndLinks", async (state) => {
        if (!state.career) {
          throw new AppError(500, "INTERNAL_SERVER_ERROR", "Career context unavailable.");
        }
        const rankedProjects = rankProjectsForRole(
          state.career,
          state.roleTitle,
          state.job?.description,
          state.purpose,
          state.request.customInstruction,
          2,
        );
        const rankedExperience = state.career.experience.slice(0, 2);
        const reqLower = state.requirements.map((r) => r.toLowerCase());
        const rankedSkills = [...state.career.skills]
          .sort((a, b) => {
            const aMatch = skillMatchesRequirements(a.name, reqLower) ? 1 : 0;
            const bMatch = skillMatchesRequirements(b.name, reqLower) ? 1 : 0;
            return bMatch - aMatch;
          })
          .slice(0, 10)
          .map((s) => s.name);

        const selectedLinks = selectRelevantLinks(
          state.career,
          state.roleTitle,
          state.requirements,
          rankedProjects,
          state.purpose,
        );

        return { rankedProjects, rankedExperience, rankedSkills, selectedLinks };
      })
      .addNode("buildPrompt", async (state) => {
        if (!state.career) {
          throw new AppError(500, "INTERNAL_SERVER_ERROR", "Career context unavailable.");
        }
        const ctx: OutreachContext = {
          channel: state.request.channel,
          purpose: state.purpose,
          mode: state.mode,
          career: state.career,
          company: {
            name: state.companyName,
            description: state.request.companyDescription?.trim() || undefined,
            stage: state.request.companyStage?.trim() || undefined,
          },
          job: state.roleTitle
            ? {
                title: state.roleTitle,
                description: state.job?.description,
                url: state.job?.jobUrl ?? undefined,
                requirements: state.requirements,
              }
            : undefined,
          recipient: {
            name: state.request.recipientName?.trim() || state.contact?.name || undefined,
            designation:
              state.request.recipientDesignation?.trim() || state.contact?.designation || undefined,
            relationship:
              state.request.recipientRelationship?.trim() || state.contact?.notes || undefined,
          },
          rankedProjects: state.rankedProjects,
          rankedExperience: state.rankedExperience,
          rankedSkills: state.rankedSkills,
          relevanceMap: state.relevanceMap,
          selectedLinks: state.selectedLinks,
          missingProfileHints: state.missingProfileHints,
          customInstructions: state.request.customInstruction?.trim() || undefined,
        };
        return selectAndBuildPrompt(ctx);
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
        const alternatives = validateOutreachAlternatives(parsed, state.request.channel, {
          allowedUrls: state.career?.allowedUrls ?? [],
          verifiedCorpusText: state.career?.verifiedCorpusText ?? "",
        });
        return { alternatives };
      })
      .addEdge(START, "retrieveCareer")
      .addEdge("retrieveCareer", "analyzeJob")
      .addEdge("analyzeJob", "rankEvidenceAndLinks")
      .addEdge("rankEvidenceAndLinks", "buildPrompt")
      .addEdge("buildPrompt", "generateDrafts")
      .addEdge("generateDrafts", "validateDrafts")
      .addEdge("validateDrafts", END)
      .compile();
  }

  async generateOutreach(
    userId: string,
    input: GenerateOutreachRequest,
  ): Promise<GenerateOutreachResponse> {
    const purpose = resolvePurpose(input);
    const mode = resolveMode(input, purpose);

    const finalState = await this.compiledGraph.invoke({
      userId,
      request: input,
      purpose,
      mode,
    });

    console.info(
      `[outreach.ai] generated channel=${input.channel} purpose=${purpose} alternatives=${finalState.alternatives.length}`,
    );

    return {
      channel: input.channel,
      purpose,
      mode,
      alternatives: finalState.alternatives,
      contextSummary: {
        company: finalState.companyName,
        role: finalState.roleTitle,
        usedProjects: finalState.rankedProjects.map((p) => p.name),
        usedSkills: finalState.rankedSkills,
        selectedLinks: finalState.selectedLinks,
        relevanceMap: finalState.relevanceMap,
        missingProfileHints: finalState.missingProfileHints,
      },
    };
  }
}
