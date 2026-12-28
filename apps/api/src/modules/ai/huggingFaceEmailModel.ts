import type { EmailFallbackReason } from "@applyflow/shared";
import OpenAI from "openai";
import { env } from "../../config/env.js";

export interface EmailModelRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface EmailModelClient {
  chat: {
    completions: {
      create: (
        body: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ) => Promise<{
        choices?: Array<{
          message?: {
            content?: string | null;
          };
        }>;
      }>;
    };
  };
}

export interface HuggingFaceEmailModelConfig {
  token: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

export class EmailProviderError extends Error {
  public readonly reason: EmailFallbackReason;
  public readonly retryableOnSameProvider: boolean;

  constructor(
    reason: EmailFallbackReason,
    message: string,
    options?: { retryableOnSameProvider?: boolean },
  ) {
    super(message);
    this.name = "EmailProviderError";
    this.reason = reason;
    this.retryableOnSameProvider = options?.retryableOnSameProvider ?? false;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function stripThinkingBlocks(raw: string): string {
  const withoutClosed = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  // Handle rare case where reasoning block was truncated before </think>
  const withoutUnclosed = withoutClosed.replace(/<think>[\s\S]*$/gi, "");
  return withoutUnclosed.trim();
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  if (typeof candidate.status === "number") return candidate.status;
  if (typeof candidate.statusCode === "number") return candidate.statusCode;
  if (typeof candidate.response?.status === "number") return candidate.response.status;
  return undefined;
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "AbortError" ||
    error.name === "APIConnectionTimeoutError" ||
    /\btimed?\s*out\b/i.test(error.message)
  );
}

function isUnsupportedExtraParamError(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status !== 400 && status !== 422) return false;
  const message = error instanceof Error ? error.message : String(error);
  return /chat_template_kwargs|enable_thinking|extra[\s_]?(?:fields?|params?|inputs?)|unknown[\s_]?(?:parameter|field|argument)|unexpected keyword/i.test(
    message,
  );
}

function classifyProviderError(error: unknown): EmailProviderError {
  if (error instanceof EmailProviderError) return error;
  if (isAbortOrTimeoutError(error)) {
    return new EmailProviderError("timeout", "Qwen email generation timed out.");
  }
  const status = getHttpStatus(error);
  if (status === 401 || status === 403) {
    return new EmailProviderError(
      "invalid_hf_token",
      "Hugging Face authentication failed.",
    );
  }
  if (status === 404 || status === 503 || status === 502 || status === 504) {
    return new EmailProviderError(
      "model_unavailable",
      "Qwen email model is currently unavailable.",
    );
  }
  if (status === 429) {
    return new EmailProviderError(
      "rate_limited",
      "Qwen email model rate limit reached.",
    );
  }
  return new EmailProviderError(
    "provider_error",
    "Qwen email generation provider error.",
  );
}

export class HuggingFaceEmailModel {
  private readonly config: HuggingFaceEmailModelConfig;
  private readonly clientFactory: (config: HuggingFaceEmailModelConfig) => EmailModelClient;

  constructor(
    config: Partial<HuggingFaceEmailModelConfig> = {},
    clientFactory?: (cfg: HuggingFaceEmailModelConfig) => EmailModelClient,
  ) {
    this.config = {
      token: (config.token ?? env.HF_TOKEN).trim(),
      baseUrl: (config.baseUrl ?? env.HF_BASE_URL).trim(),
      model: (config.model ?? env.HF_MODEL).trim(),
      temperature: config.temperature ?? env.HF_EMAIL_TEMPERATURE,
      maxTokens: config.maxTokens ?? env.HF_EMAIL_MAX_TOKENS,
      timeoutMs: config.timeoutMs ?? env.HF_TIMEOUT_MS,
    };
    this.clientFactory =
      clientFactory ??
      ((cfg) =>
        new OpenAI({
          baseURL: cfg.baseUrl,
          apiKey: cfg.token,
          timeout: cfg.timeoutMs,
          maxRetries: 0,
        }) as unknown as EmailModelClient);
  }

  get isConfigured(): boolean {
    return Boolean(this.config.token);
  }

  get modelName(): string {
    return this.config.model;
  }

  async generate(request: EmailModelRequest): Promise<string> {
    if (!this.config.token) {
      throw new EmailProviderError(
        "missing_hf_token",
        "Hugging Face email model is not configured.",
      );
    }

    const client = this.clientFactory(this.config);
    const baseBody: Record<string, unknown> = {
      model: this.config.model,
      temperature: request.temperature ?? this.config.temperature,
      max_tokens: request.maxTokens ?? this.config.maxTokens,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
    };

    const callOnce = async (withNoThinking: boolean): Promise<string> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const body = withNoThinking
          ? { ...baseBody, chat_template_kwargs: { enable_thinking: false } }
          : baseBody;
        const response = await client.chat.completions.create(body, {
          signal: controller.signal,
        });
        const content = response.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) {
          throw new EmailProviderError("malformed_output", "Qwen returned an empty completion.", {
            retryableOnSameProvider: true,
          });
        }
        const cleaned = stripThinkingBlocks(content);
        if (!cleaned) {
          throw new EmailProviderError(
            "malformed_output",
            "Qwen returned only reasoning text without a final response.",
            { retryableOnSameProvider: true },
          );
        }
        return cleaned;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      return await callOnce(true);
    } catch (error) {
      if (isUnsupportedExtraParamError(error)) {
        try {
          return await callOnce(false);
        } catch (retryError) {
          throw classifyProviderError(retryError);
        }
      }
      throw classifyProviderError(error);
    }
  }
}
