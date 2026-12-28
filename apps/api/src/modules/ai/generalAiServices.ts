import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import type {
  ExtractedJobData,
  ExtractedReferralData,
  JobSourceType,
  ReferralSourceType,
} from "@applyflow/shared";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/appError.js";
import { extractJobFromHtml, extractJobFromText } from "../../utils/jobExtractor.js";
import { extractReferralFromText } from "../../utils/referralExtractor.js";
import {
  extractPdfDocumentData,
  parseResumeText,
  type ParsedResumeData,
  type PdfLineLink,
} from "../../utils/resumeParser.js";

/**
 * Gemini-only general AI service for all NON-email tasks.
 * Never routes to Hugging Face / Qwen.
 */
export class GeneralAIService {
  constructor(
    private readonly apiKey: string = env.GEMINI_API_KEY,
    private readonly modelName: string = env.GEMINI_MODEL,
  ) {}

  get isConfigured(): boolean {
    return Boolean(this.apiKey.trim());
  }

  async invokeText(input: {
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
  }): Promise<string> {
    const key = this.apiKey.trim();
    if (!key) {
      throw new AppError(503, "AI_NOT_CONFIGURED", "AI analysis is currently unavailable.");
    }
    const model = new ChatGoogleGenerativeAI({
      apiKey: key,
      model: this.modelName,
      temperature: input.temperature ?? 0.2,
    });
    const response = await model.invoke([
      new SystemMessage(input.systemPrompt),
      new HumanMessage(input.userPrompt),
    ]);
    const content = response.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => (typeof part === "string" ? part : "text" in part ? String(part.text) : ""))
        .join("");
    }
    return "";
  }
}

/**
 * Centralized job extraction & analysis facade (Gemini/deterministic extractors — never Qwen).
 */
export class JobAnalysisService {
  constructor(private readonly generalAi: GeneralAIService = new GeneralAIService()) {}

  extractFromText(
    text: string,
    sourceType: JobSourceType = "MANUAL",
    jobUrl = "",
  ): ExtractedJobData {
    return extractJobFromText(text, sourceType, jobUrl);
  }

  extractFromHtml(html: string, sourceUrl: string): ExtractedJobData {
    return extractJobFromHtml(html, sourceUrl);
  }

  get geminiAvailable(): boolean {
    return this.generalAi.isConfigured;
  }
}

/**
 * Centralized referral extraction facade (deterministic/Gemini — never Qwen).
 */
export class ReferralExtractionService {
  constructor(private readonly generalAi: GeneralAIService = new GeneralAIService()) {}

  extractFromText(
    text: string,
    sourceType: ReferralSourceType = "MANUAL",
  ): ExtractedReferralData {
    return extractReferralFromText(text, sourceType);
  }

  get geminiAvailable(): boolean {
    return this.generalAi.isConfigured;
  }
}

/**
 * Centralized resume extraction facade (PDF parser/Gemini — never Qwen).
 */
export class ResumeExtractionService {
  constructor(private readonly generalAi: GeneralAIService = new GeneralAIService()) {}

  async extractFromPdf(buffer: Buffer) {
    return extractPdfDocumentData(buffer);
  }

  parseText(rawText: string, lineLinks: PdfLineLink[] = []): ParsedResumeData {
    return parseResumeText(rawText, lineLinks);
  }

  get geminiAvailable(): boolean {
    return this.generalAi.isConfigured;
  }
}
