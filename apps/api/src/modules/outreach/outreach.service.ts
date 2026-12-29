import crypto from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type {
  EmailFallbackReason,
  EmailProvider,
  GenerateOutreachRequest,
  GenerateOutreachResponse,
  OutreachAction,
  OutreachAlternativeDTO,
  OutreachAnalysisDTO,
  OutreachMode,
  OutreachPurpose,
  OutreachRelevanceItemDTO,
  OutreachSelectedLinkDTO,
  OutreachTone,
} from "@applyflow/shared";
import { env } from "../../config/env.js";
import type {
  GmailRepository,
  JobEntity,
  JobsRepository,
  ProfileRepository,
  ReferralContactEntity,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { extractJobDetailsFromText } from "../../utils/jobExtractor.js";
import { EmailGenerationService } from "../ai/emailGenerationService.js";
import { GeminiEmailFallback } from "../ai/geminiEmailFallback.js";
import { HuggingFaceEmailModel } from "../ai/huggingFaceEmailModel.js";
import {
  analyzeJobToProfileMatch,
  buildRelevanceMap,
  extractJobRequirements,
  rankProjectsForRole,
  selectRelevantLinks,
} from "./outreach.analyzer.js";
import {
  resolveAction,
  resolveMode,
  resolvePurpose,
  resolveTone,
  retrieveUserOutreachEntities,
} from "./outreach.context.js";
import { selectAndBuildPrompt } from "./outreach.prompts.js";
import type { CareerContext, OutreachContext } from "./outreach.types.js";
import {
  collectFactualityWarnings,
  parseRawOutreachPayload,
  validateOutreachAlternatives,
} from "./outreach.validator.js";

export type OutreachLlmRunner = (input: {
  systemPrompt: string;
  userPrompt: string;
}) => Promise<string>;

export function createDefaultGeminiOutreachRunner(
  apiKey: string = env.GEMINI_API_KEY,
  modelName: string = env.GEMINI_MODEL,
): OutreachLlmRunner {
  const fallback = new GeminiEmailFallback({ apiKey, model: modelName });
  return async ({ systemPrompt, userPrompt }) => {
    if (!fallback.isConfigured) {
      throw new AppError(
        503,
        "AI_NOT_CONFIGURED",
        "AI outreach generation is currently unavailable. You can still edit and use starter templates.",
      );
    }
    try {
      return await fallback.generate({ systemPrompt, userPrompt });
    } catch {
      throw new AppError(
        502,
        "AI_GENERATION_FAILED",
        "Unable to generate outreach suggestions right now. Please try again.",
      );
    }
  };
}

const OutreachState = Annotation.Root({
  requestId: Annotation<string>(),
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
  tone: Annotation<OutreachTone>({
    reducer: (_prev, next) => next,
    default: () => "professional_direct",
  }),
  action: Annotation<OutreachAction>({
    reducer: (_prev, next) => next,
    default: () => "generate",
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
  previousContactDate: Annotation<string | undefined>({
    reducer: (_prev, next) => next,
    default: () => undefined,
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
  analysis: Annotation<OutreachAnalysisDTO>({
    reducer: (_prev, next) => next,
    default: () => ({
      role: null,
      requiredSkills: [],
      matchedSkills: [],
      relevantProjects: [],
      relevantAchievements: [],
      gaps: [],
    }),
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
  alternatives: Annotation<OutreachAlternativeDTO[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  includedFacts: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  omittedFacts: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  warnings: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  provider: Annotation<EmailProvider>({
    reducer: (_prev, next) => next,
    default: () => "qwen",
  }),
  fallbackUsed: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  fallbackReason: Annotation<EmailFallbackReason | null>({
    reducer: (_prev, next) => next,
    default: () => null,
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

function mergeUnique(base: string[], extra: string[], max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...base, ...extra]) {
    const clean = item.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

export class OutreachService {
  private readonly compiledGraph;
  private readonly emailGenerationService: EmailGenerationService | null;
  private readonly legacyLlmRunner: OutreachLlmRunner | null;

  constructor(
    private readonly profileRepo: ProfileRepository,
    private readonly referralsRepo: ReferralsRepository,
    private readonly jobsRepo: JobsRepository,
    emailServiceOrRunner?: EmailGenerationService | OutreachLlmRunner,
    private readonly gmailRepo?: GmailRepository,
  ) {
    if (typeof emailServiceOrRunner === "function") {
      this.emailGenerationService = null;
      this.legacyLlmRunner = emailServiceOrRunner;
    } else if (emailServiceOrRunner instanceof EmailGenerationService) {
      this.emailGenerationService = emailServiceOrRunner;
      this.legacyLlmRunner = null;
    } else {
      this.emailGenerationService = new EmailGenerationService({
        primaryModel: new HuggingFaceEmailModel(),
        fallbackModel: new GeminiEmailFallback(),
      });
      this.legacyLlmRunner = null;
    }

    this.compiledGraph = new StateGraph(OutreachState)
      .addNode("retrieveCareer", async (state) => {
        const loaded = await retrieveUserOutreachEntities(
          state.userId,
          state.request,
          this.profileRepo,
          this.referralsRepo,
          this.jobsRepo,
          this.gmailRepo,
        );
        return {
          career: loaded.career,
          contact: loaded.contact,
          job: loaded.job,
          companyName: loaded.companyName || "your team",
          roleTitle: loaded.roleTitle,
          previousContactDate: loaded.previousContactDate,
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

        const analysis = analyzeJobToProfileMatch({
          roleTitle: state.roleTitle,
          requirements: state.requirements,
          relevanceMap: state.relevanceMap,
          rankedProjects,
          career: state.career,
        });

        const selectedLinks = selectRelevantLinks(
          state.career,
          state.roleTitle,
          state.requirements,
          rankedProjects,
          state.purpose,
        );

        return { rankedProjects, rankedExperience, rankedSkills, analysis, selectedLinks };
      })
      .addNode("buildPrompt", async (state) => {
        if (!state.career) {
          throw new AppError(500, "INTERNAL_SERVER_ERROR", "Career context unavailable.");
        }
        const ctx: OutreachContext = {
          channel: state.request.channel,
          purpose: state.purpose,
          mode: state.mode,
          tone: state.tone,
          action: state.action,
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
          analysis: state.analysis,
          selectedLinks: state.selectedLinks,
          missingProfileHints: state.missingProfileHints,
          previousContactDate: state.previousContactDate,
          existingSubject: state.request.existingSubject?.trim() || undefined,
          existingBody: state.request.existingBody?.trim() || undefined,
          customInstructions: state.request.customInstruction?.trim() || undefined,
        };
        return selectAndBuildPrompt(ctx);
      })
      .addNode("generateAndValidate", async (state) => {
        const parseAndValidate = (rawOutput: string) => {
          const payload = parseRawOutreachPayload(rawOutput);
          const alternatives = validateOutreachAlternatives(
            payload.alternatives,
            state.request.channel,
            {
              allowedUrls: state.career?.allowedUrls ?? [],
              verifiedCorpusText: state.career?.verifiedCorpusText ?? "",
              action: state.action,
              existingBody: state.request.existingBody,
              candidateName: state.career?.candidate.name,
              companyName: state.companyName,
            },
          );
          const factualityWarnings = collectFactualityWarnings({
            alternatives,
            verifiedCorpusText: state.career?.verifiedCorpusText ?? "",
            candidateName: state.career?.candidate.name,
            companyName: state.companyName,
          });
          const groundedFacts = [
            ...state.rankedProjects.map((p) => `Project: ${p.name}`),
            ...state.rankedExperience.map((e) => `${e.designation} at ${e.company}`),
            ...state.analysis.matchedSkills.slice(0, 3).map((s) => `Skill: ${s}`),
          ];
          const computedOmitted = [
            ...state.analysis.gaps.map((g) => `Unverified requirement omitted: ${g}`),
            ...state.missingProfileHints.slice(0, 2),
          ];

          return {
            alternatives,
            includedFacts: mergeUnique(groundedFacts, payload.includedFacts, 8),
            omittedFacts: mergeUnique(computedOmitted, payload.omittedFacts, 8),
            warnings: mergeUnique(factualityWarnings, payload.warnings, 6),
          };
        };

        if (this.emailGenerationService) {
          const result = await this.emailGenerationService.generate({
            requestId: state.requestId,
            taskType: `${state.request.channel}:${state.purpose}`,
            action: state.action,
            systemPrompt: state.systemPrompt,
            userPrompt: state.userPrompt,
            parseAndValidate,
          });
          return {
            ...result.value,
            provider: result.provider,
            fallbackUsed: result.fallbackUsed,
            fallbackReason: result.fallbackReason,
          };
        }

        const raw = await this.legacyLlmRunner!({
          systemPrompt: state.systemPrompt,
          userPrompt: state.userPrompt,
        });
        const validated = parseAndValidate(raw);
        return {
          ...validated,
          provider: "qwen" as EmailProvider,
          fallbackUsed: false,
          fallbackReason: null,
        };
      })
      .addEdge(START, "retrieveCareer")
      .addEdge("retrieveCareer", "analyzeJob")
      .addEdge("analyzeJob", "rankEvidenceAndLinks")
      .addEdge("rankEvidenceAndLinks", "buildPrompt")
      .addEdge("buildPrompt", "generateAndValidate")
      .addEdge("generateAndValidate", END)
      .compile();
  }

  getProviderHealth() {
    if (this.emailGenerationService) {
      return this.emailGenerationService.getHealthSummary();
    }
    return {
      primaryProvider: "qwen" as const,
      qwenConfigured: true,
      qwenModel: env.HF_MODEL,
      fallbackProvider: "gemini" as const,
      fallbackConfigured: Boolean(env.GEMINI_API_KEY.trim()),
      fallbackModel: env.GEMINI_MODEL,
    };
  }

  async generateOutreach(
    userId: string,
    input: GenerateOutreachRequest,
  ): Promise<GenerateOutreachResponse> {
    const requestId = crypto.randomUUID().slice(0, 12);
    const purpose = resolvePurpose(input);
    const mode = resolveMode(input, purpose);
    const tone = resolveTone(input);
    const action = resolveAction(input);

    const finalState = await this.compiledGraph.invoke({
      requestId,
      userId,
      request: input,
      purpose,
      mode,
      tone,
      action,
    });

    const primary = finalState.alternatives[0];
    const jobRecruiterEmail = finalState.job
      ? extractJobDetailsFromText(
          finalState.job.description,
          finalState.job.jobUrl ?? "",
        ).recruiterContact?.email?.trim().toLowerCase()
      : undefined;
    const resolvedRecipientEmail =
      finalState.contact?.email?.trim().toLowerCase() || jobRecruiterEmail || null;

    return {
      channel: input.channel,
      purpose,
      type: purpose,
      mode,
      tone,
      action,
      provider: finalState.provider,
      fallbackUsed: finalState.fallbackUsed,
      fallbackReason: finalState.fallbackReason,
      requestId,
      subject: primary?.subject ?? null,
      body: primary?.body ?? "",
      recipientEmail: resolvedRecipientEmail,
      ccEmails: [],
      bccEmails: [],
      alternatives: finalState.alternatives,
      includedFacts: finalState.includedFacts,
      omittedFacts: finalState.omittedFacts,
      warnings: finalState.warnings,
      analysis: finalState.analysis,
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
