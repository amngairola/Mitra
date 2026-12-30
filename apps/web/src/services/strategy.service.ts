import type {
  ApproveStrategyRequest,
  RegenerateStrategyEmailRequest,
  StartStrategyRequest,
  StrategyExecutionSnapshot,
  StrategySseEvent,
} from "@applyflow/shared";
import { apiClient, apiStreamFetch } from "@/lib/api-client";
import { extractSseFramesFromBuffer } from "@/lib/strategy-stream";

export { extractSseFramesFromBuffer };

export interface SseSubscriptionHandlers {
  onEvent: (event: StrategySseEvent) => void;
  onError?: (error: Error) => void;
  onClose?: () => void;
}

export const strategyService = {
  async startExecution(input: StartStrategyRequest): Promise<StrategyExecutionSnapshot> {
    const res = await apiClient.post<{ execution: StrategyExecutionSnapshot }>(
      "/api/strategy/executions",
      input,
    );
    return res.execution;
  },

  async listExecutions(
    jobId?: string,
    signal?: AbortSignal,
  ): Promise<StrategyExecutionSnapshot[]> {
    const query = jobId ? `?jobId=${encodeURIComponent(jobId)}` : "";
    const res = await apiClient.get<{ executions: StrategyExecutionSnapshot[] }>(
      `/api/strategy/executions${query}`,
      { signal },
    );
    return res.executions;
  },

  async getExecution(
    executionId: string,
    signal?: AbortSignal,
  ): Promise<StrategyExecutionSnapshot> {
    const res = await apiClient.get<{ execution: StrategyExecutionSnapshot }>(
      `/api/strategy/executions/${encodeURIComponent(executionId)}`,
      { signal },
    );
    return res.execution;
  },

  async approveExecution(
    executionId: string,
    input: ApproveStrategyRequest,
  ): Promise<StrategyExecutionSnapshot> {
    const res = await apiClient.post<{ execution: StrategyExecutionSnapshot }>(
      `/api/strategy/executions/${encodeURIComponent(executionId)}/approve`,
      input,
    );
    return res.execution;
  },

  async regenerateEmail(
    executionId: string,
    input: RegenerateStrategyEmailRequest,
  ): Promise<StrategyExecutionSnapshot> {
    const res = await apiClient.post<{ execution: StrategyExecutionSnapshot }>(
      `/api/strategy/executions/${encodeURIComponent(executionId)}/regenerate-email`,
      input,
    );
    return res.execution;
  },

  async subscribeToStream(
    executionId: string,
    handlers: SseSubscriptionHandlers,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await apiStreamFetch(
      `/api/strategy/executions/${encodeURIComponent(executionId)}/stream`,
      { method: "GET", signal },
    );

    if (!response.body) {
      throw new Error("Streaming response body is unavailable");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, remainder } = extractSseFramesFromBuffer(buffer);
        buffer = remainder;
        for (const evt of events) {
          handlers.onEvent(evt);
        }
      }
      if (buffer.trim()) {
        const { events } = extractSseFramesFromBuffer(`${buffer}\n\n`);
        for (const evt of events) {
          handlers.onEvent(evt);
        }
      }
      handlers.onClose?.();
    } catch (error) {
      if (signal?.aborted) return;
      handlers.onError?.(
        error instanceof Error ? error : new Error("Strategy stream connection interrupted"),
      );
    } finally {
      reader.releaseLock();
    }
  },
};
