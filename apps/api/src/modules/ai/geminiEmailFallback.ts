import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { env } from "../../config/env.js";
import { EmailProviderError, type EmailModelRequest } from "./huggingFaceEmailModel.js";

export interface GeminiEmailFallbackConfig {
  apiKey: string;
  model: string;
  temperature: number;
  timeoutMs: number;
}

export class GeminiEmailFallback {
  private readonly config: GeminiEmailFallbackConfig;
  private readonly customInvoker?: (request: EmailModelRequest) => Promise<string>;

  constructor(
    config: Partial<GeminiEmailFallbackConfig> = {},
    customInvoker?: (request: EmailModelRequest) => Promise<string>,
  ) {
    this.config = {
      apiKey: (config.apiKey ?? env.GEMINI_API_KEY).trim(),
      model: (config.model ?? env.GEMINI_MODEL).trim(),
      temperature: config.temperature ?? 0.65,
      timeoutMs: config.timeoutMs ?? env.HF_TIMEOUT_MS,
    };
    this.customInvoker = customInvoker;
  }

  get isConfigured(): boolean {
    return Boolean(this.customInvoker || this.config.apiKey);
  }

  get modelName(): string {
    return this.config.model;
  }

  async generate(request: EmailModelRequest): Promise<string> {
    if (this.customInvoker) {
      return this.withTimeout(this.customInvoker(request));
    }

    if (!this.config.apiKey) {
      throw new EmailProviderError(
        "provider_error",
        "Gemini fallback model is not configured.",
      );
    }

    const model = new ChatGoogleGenerativeAI({
      apiKey: this.config.apiKey,
      model: this.config.model,
      temperature: request.temperature ?? this.config.temperature,
    });

    try {
      const response = await this.withTimeout(
        model.invoke([
          new SystemMessage(request.systemPrompt),
          new HumanMessage(request.userPrompt),
        ]),
      );
      const content = response.content;
      const text =
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content
                .map((part) =>
                  typeof part === "string" ? part : "text" in part ? String(part.text) : "",
                )
                .join("")
            : "";
      if (!text.trim()) {
        throw new EmailProviderError("malformed_output", "Gemini returned an empty completion.");
      }
      return text.trim();
    } catch (error) {
      if (error instanceof EmailProviderError) throw error;
      if (error instanceof Error && /\btimed?\s*out\b|abort/i.test(error.message)) {
        throw new EmailProviderError("timeout", "Gemini email fallback timed out.");
      }
      throw new EmailProviderError("provider_error", "Gemini email fallback failed.");
    }
  }

  private async withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new EmailProviderError("timeout", "Gemini email fallback timed out."));
          }, this.config.timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
