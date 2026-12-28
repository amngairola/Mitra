import type { EmailFallbackReason, EmailProvider, OutreachAction } from "@applyflow/shared";
import { AppError } from "../../utils/appError.js";
import { GeminiEmailFallback } from "./geminiEmailFallback.js";
import {
  EmailProviderError,
  HuggingFaceEmailModel,
  type EmailModelRequest,
} from "./huggingFaceEmailModel.js";

export interface EmailGenerationRequest<T> extends EmailModelRequest {
  requestId: string;
  taskType: string;
  action: OutreachAction;
  /** Parses and validates raw completion text. Throw EmailProviderError("malformed_output") or AppError("AI_OUTPUT_INVALID") on bad output. */
  parseAndValidate: (rawOutput: string) => T;
}

export interface EmailGenerationResult<T> {
  value: T;
  provider: EmailProvider;
  fallbackUsed: boolean;
  fallbackReason: EmailFallbackReason | null;
  latencyMs: number;
}

export interface EmailProviderHealthSummary {
  primaryProvider: "qwen";
  qwenConfigured: boolean;
  qwenModel: string;
  fallbackProvider: "gemini";
  fallbackConfigured: boolean;
  fallbackModel: string;
}

function logEmailDiagnostic(fields: {
  requestId: string;
  taskType: string;
  action: OutreachAction;
  primaryProvider: "qwen";
  actualProvider: EmailProvider | "none";
  fallbackUsed: boolean;
  fallbackReason: EmailFallbackReason | null;
  latencyMs: number;
  status: "success" | "failure";
}): void {
  const parts = [
    `[email.ai]`,
    `requestId=${fields.requestId}`,
    `taskType=${fields.taskType}`,
    `action=${fields.action}`,
    `primaryProvider=${fields.primaryProvider}`,
    `actualProvider=${fields.actualProvider}`,
    `fallbackUsed=${fields.fallbackUsed}`,
    ...(fields.fallbackReason ? [`fallbackReason=${fields.fallbackReason}`] : []),
    `latencyMs=${fields.latencyMs}`,
    `status=${fields.status}`,
  ];
  if (fields.status === "success") {
    console.info(parts.join(" "));
  } else {
    console.error(parts.join(" "));
  }
}

function isMalformedOutputError(error: unknown): boolean {
  if (error instanceof EmailProviderError && error.reason === "malformed_output") return true;
  if (error instanceof AppError && error.code === "AI_OUTPUT_INVALID") return true;
  return false;
}

function isClientValidationError(error: unknown): boolean {
  return error instanceof AppError && error.statusCode >= 400 && error.statusCode < 500;
}

/**
 * Centralized email-writing orchestrator.
 * - Qwen3-14B (Hugging Face Inference Providers) is strictly PRIMARY for all email/outreach tasks.
 * - Gemini is strictly FALLBACK only when Qwen is unconfigured, unavailable, times out, rate limits,
 *   or returns malformed output after retry.
 * - Never trusts model-supplied provider metadata; always sets `provider` from routing logic.
 */
export class EmailGenerationService {
  private readonly primaryModel: HuggingFaceEmailModel;
  private readonly fallbackModel: GeminiEmailFallback;
  private readonly maxMalformedRetries: number;

  constructor(options?: {
    primaryModel?: HuggingFaceEmailModel;
    fallbackModel?: GeminiEmailFallback;
    maxMalformedRetries?: number;
  }) {
    this.primaryModel = options?.primaryModel ?? new HuggingFaceEmailModel();
    this.fallbackModel = options?.fallbackModel ?? new GeminiEmailFallback();
    this.maxMalformedRetries = options?.maxMalformedRetries ?? 1;
  }

  getHealthSummary(): EmailProviderHealthSummary {
    return {
      primaryProvider: "qwen",
      qwenConfigured: this.primaryModel.isConfigured,
      qwenModel: this.primaryModel.modelName,
      fallbackProvider: "gemini",
      fallbackConfigured: this.fallbackModel.isConfigured,
      fallbackModel: this.fallbackModel.modelName,
    };
  }

  async generate<T>(req: EmailGenerationRequest<T>): Promise<EmailGenerationResult<T>> {
    const startMs = Date.now();
    let fallbackReason: EmailFallbackReason | null = null;

    // 1. Primary attempt: Qwen3-14B via Hugging Face Inference Providers
    const maxPrimaryAttempts = 1 + Math.max(0, this.maxMalformedRetries);
    for (let attempt = 0; attempt < maxPrimaryAttempts; attempt++) {
      try {
        const promptAddendum =
          attempt > 0
            ? `${req.userPrompt}\n\nIMPORTANT: Your previous response was invalid JSON or missed required fields. Return ONLY a single strictly valid JSON object with no markdown fences and no extra commentary.`
            : req.userPrompt;

        const raw = await this.primaryModel.generate({
          systemPrompt: req.systemPrompt,
          userPrompt: promptAddendum,
          temperature: attempt > 0 ? 0.35 : req.temperature,
          maxTokens: req.maxTokens,
        });
        const parsed = req.parseAndValidate(raw);
        const latencyMs = Date.now() - startMs;
        logEmailDiagnostic({
          requestId: req.requestId,
          taskType: req.taskType,
          action: req.action,
          primaryProvider: "qwen",
          actualProvider: "qwen",
          fallbackUsed: false,
          fallbackReason: null,
          latencyMs,
          status: "success",
        });
        return {
          value: parsed,
          provider: "qwen",
          fallbackUsed: false,
          fallbackReason: null,
          latencyMs,
        };
      } catch (error) {
        // Never fall back or retry on user/validation/auth errors
        if (isClientValidationError(error)) {
          throw error;
        }
        if (isMalformedOutputError(error)) {
          fallbackReason = "malformed_output";
          if (attempt + 1 < maxPrimaryAttempts) continue;
          break;
        }
        if (error instanceof EmailProviderError) {
          fallbackReason = error.reason;
          break;
        }
        fallbackReason = "provider_error";
        break;
      }
    }

    // 2. Fallback attempt: Gemini (only when primary failed due to provider/availability/malformed output)
    if (!this.fallbackModel.isConfigured) {
      const latencyMs = Date.now() - startMs;
      logEmailDiagnostic({
        requestId: req.requestId,
        taskType: req.taskType,
        action: req.action,
        primaryProvider: "qwen",
        actualProvider: "none",
        fallbackUsed: false,
        fallbackReason,
        latencyMs,
        status: "failure",
      });
      if (fallbackReason === "missing_hf_token") {
        throw new AppError(
          503,
          "AI_NOT_CONFIGURED",
          "AI email generation is currently unavailable. You can still edit and use starter templates.",
        );
      }
      throw new AppError(
        502,
        "AI_GENERATION_FAILED",
        "Unable to generate email drafts right now. Please try again in a moment.",
      );
    }

    try {
      const rawFallback = await this.fallbackModel.generate({
        systemPrompt: req.systemPrompt,
        userPrompt: req.userPrompt,
        temperature: req.temperature,
        maxTokens: req.maxTokens,
      });
      const parsedFallback = req.parseAndValidate(rawFallback);
      const latencyMs = Date.now() - startMs;
      logEmailDiagnostic({
        requestId: req.requestId,
        taskType: req.taskType,
        action: req.action,
        primaryProvider: "qwen",
        actualProvider: "gemini",
        fallbackUsed: true,
        fallbackReason: fallbackReason ?? "provider_error",
        latencyMs,
        status: "success",
      });
      return {
        value: parsedFallback,
        provider: "gemini",
        fallbackUsed: true,
        fallbackReason: fallbackReason ?? "provider_error",
        latencyMs,
      };
    } catch (fallbackError) {
      if (isClientValidationError(fallbackError)) {
        throw fallbackError;
      }
      const latencyMs = Date.now() - startMs;
      logEmailDiagnostic({
        requestId: req.requestId,
        taskType: req.taskType,
        action: req.action,
        primaryProvider: "qwen",
        actualProvider: "none",
        fallbackUsed: true,
        fallbackReason: fallbackReason ?? "provider_error",
        latencyMs,
        status: "failure",
      });
      if (isMalformedOutputError(fallbackError)) {
        throw new AppError(
          502,
          "AI_OUTPUT_INVALID",
          "Generated email suggestions did not meet quality checks. Please try again.",
        );
      }
      throw new AppError(
        503,
        "AI_GENERATION_FAILED",
        "AI email generation is temporarily unavailable. Please try again or edit a starter template.",
      );
    }
  }
}
