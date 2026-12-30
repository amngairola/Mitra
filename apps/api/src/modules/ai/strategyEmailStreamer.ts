import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import type { EmailFallbackReason, StrategyTokenUsage } from "@applyflow/shared";
import OpenAI from "openai";
import { env } from "../../config/env.js";

export interface StreamEmailGenerationInput {
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  onDelta?: (delta: string, accumulated: string, provider: "qwen" | "gemini") => void;
}

export interface StreamEmailGenerationResult {
  rawText: string;
  provider: "qwen" | "gemini";
  model: string;
  fallbackUsed: boolean;
  fallbackReason: EmailFallbackReason | null;
  tokenUsage: StrategyTokenUsage | null;
}

export interface StrategyEmailStreamer {
  streamEmail(input: StreamEmailGenerationInput): Promise<StreamEmailGenerationResult>;
}

/**
 * Stateful filter that strips `<think>...</think>` reasoning blocks across arbitrary
 * token chunks so internal model thought tokens never reach client SSE streams.
 */
export class ThinkBlockStreamFilter {
  private buffer = "";
  private insideThink = false;

  push(chunk: string): string {
    if (!chunk) return "";
    this.buffer += chunk;
    let output = "";

    while (this.buffer.length > 0) {
      if (this.insideThink) {
        const closeIndex = this.buffer.indexOf("</think>");
        if (closeIndex === -1) {
          // Keep tail up to 8 chars in case `</think>` spans chunks.
          if (this.buffer.length > 8) {
            this.buffer = this.buffer.slice(-8);
          }
          break;
        }
        this.buffer = this.buffer.slice(closeIndex + "</think>".length);
        this.insideThink = false;
      } else {
        const openIndex = this.buffer.indexOf("<think>");
        if (openIndex === -1) {
          // Hold back a potential partial `<think>` prefix at the tail.
          const partialStart = findPartialTagPrefix(this.buffer, "<think>");
          output += this.buffer.slice(0, this.buffer.length - partialStart);
          this.buffer = this.buffer.slice(this.buffer.length - partialStart);
          break;
        }
        output += this.buffer.slice(0, openIndex);
        this.buffer = this.buffer.slice(openIndex + "<think>".length);
        this.insideThink = true;
      }
    }

    return output;
  }

  flush(): string {
    if (this.insideThink) {
      this.buffer = "";
      return "";
    }
    const remaining = this.buffer;
    this.buffer = "";
    return remaining;
  }
}

function findPartialTagPrefix(text: string, tag: string): number {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len > 0; len -= 1) {
    if (text.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

function classifyHfFailureReason(error: unknown): EmailFallbackReason {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status)
      : undefined;

  if (status === 401 || status === 403 || msg.includes("unauthorized") || msg.includes("invalid token")) {
    return "invalid_hf_token";
  }
  if (status === 429 || msg.includes("rate limit")) {
    return "rate_limited";
  }
  if (msg.includes("timeout") || msg.includes("aborted")) {
    return "timeout";
  }
  if (status === 404 || status === 503 || msg.includes("unavailable") || msg.includes("not found")) {
    return "model_unavailable";
  }
  return "provider_error";
}

function extractGeminiChunkText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") return item;
        if (typeof item === "object" && item !== null && "text" in item) {
          return typeof (item as { text?: unknown }).text === "string"
            ? (item as { text: string }).text
            : "";
        }
        return "";
      })
      .join("");
  }
  return "";
}

export class DefaultStrategyEmailStreamer implements StrategyEmailStreamer {
  async streamEmail(input: StreamEmailGenerationInput): Promise<StreamEmailGenerationResult> {
    let fallbackReason: EmailFallbackReason | null = null;

    if (!env.HF_TOKEN) {
      fallbackReason = "missing_hf_token";
    } else {
      try {
        return await this.streamWithQwen(input);
      } catch (error) {
        if (input.signal?.aborted) {
          throw error;
        }
        fallbackReason = classifyHfFailureReason(error);
      }
    }

    if (!env.GEMINI_API_KEY) {
      throw new Error(
        `Neither Qwen (${fallbackReason ?? "unavailable"}) nor Gemini (missing API key) is available`,
      );
    }

    return await this.streamWithGemini(input, true, fallbackReason);
  }

  private async streamWithQwen(
    input: StreamEmailGenerationInput,
  ): Promise<StreamEmailGenerationResult> {
    const client = new OpenAI({
      apiKey: env.HF_TOKEN,
      baseURL: env.HF_BASE_URL,
      timeout: env.HF_TIMEOUT_MS,
    });

    const filter = new ThinkBlockStreamFilter();
    let accumulated = "";
    let tokenUsage: StrategyTokenUsage | null = null;

    const stream = await client.chat.completions.create(
      {
        model: env.HF_MODEL,
        temperature: env.HF_EMAIL_TEMPERATURE,
        max_tokens: env.HF_EMAIL_MAX_TOKENS,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: "system", content: input.systemPrompt },
          { role: "user", content: input.userPrompt },
        ],
      },
      { signal: input.signal },
    );

    for await (const chunk of stream) {
      if (chunk.usage) {
        tokenUsage = {
          promptTokens: chunk.usage.prompt_tokens ?? null,
          completionTokens: chunk.usage.completion_tokens ?? null,
          totalTokens: chunk.usage.total_tokens ?? null,
          estimatedCostUsd: null,
        };
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta.length > 0) {
        const cleanDelta = filter.push(delta);
        if (cleanDelta.length > 0) {
          accumulated += cleanDelta;
          input.onDelta?.(cleanDelta, accumulated, "qwen");
        }
      }
    }

    const tail = filter.flush();
    if (tail.length > 0) {
      accumulated += tail;
      input.onDelta?.(tail, accumulated, "qwen");
    }

    if (!accumulated.trim()) {
      throw new Error("Qwen returned an empty response");
    }

    return {
      rawText: accumulated.trim(),
      provider: "qwen",
      model: env.HF_MODEL,
      fallbackUsed: false,
      fallbackReason: null,
      tokenUsage,
    };
  }

  private async streamWithGemini(
    input: StreamEmailGenerationInput,
    fallbackUsed: boolean,
    fallbackReason: EmailFallbackReason | null,
  ): Promise<StreamEmailGenerationResult> {
    const model = new ChatGoogleGenerativeAI({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      temperature: 0.45,
      maxRetries: 1,
    });

    const filter = new ThinkBlockStreamFilter();
    let accumulated = "";
    let tokenUsage: StrategyTokenUsage | null = null;

    const stream = await model.stream(
      [new SystemMessage(input.systemPrompt), new HumanMessage(input.userPrompt)],
      { signal: input.signal },
    );

    for await (const chunk of stream) {
      const usageMeta = (chunk as { usage_metadata?: Record<string, unknown> }).usage_metadata;
      if (usageMeta) {
        const inputTokens =
          typeof usageMeta.input_tokens === "number" ? usageMeta.input_tokens : null;
        const outputTokens =
          typeof usageMeta.output_tokens === "number" ? usageMeta.output_tokens : null;
        const totalTokens =
          typeof usageMeta.total_tokens === "number" ? usageMeta.total_tokens : null;
        tokenUsage = {
          promptTokens: inputTokens,
          completionTokens: outputTokens,
          totalTokens,
          estimatedCostUsd: null,
        };
      }
      const delta = extractGeminiChunkText(chunk.content);
      if (delta.length > 0) {
        const cleanDelta = filter.push(delta);
        if (cleanDelta.length > 0) {
          accumulated += cleanDelta;
          input.onDelta?.(cleanDelta, accumulated, "gemini");
        }
      }
    }

    const tail = filter.flush();
    if (tail.length > 0) {
      accumulated += tail;
      input.onDelta?.(tail, accumulated, "gemini");
    }

    if (!accumulated.trim()) {
      throw new Error("Gemini fallback returned an empty response");
    }

    return {
      rawText: accumulated.trim(),
      provider: "gemini",
      model: env.GEMINI_MODEL,
      fallbackUsed,
      fallbackReason,
      tokenUsage,
    };
  }
}
