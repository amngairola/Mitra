"use client";

import type {
  ApproveStrategyRequest,
  RegenerateStrategyEmailRequest,
  StartStrategyRequest,
  StrategyExecutionSnapshot,
} from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { queryKeys } from "@/lib/query-keys";
import { applyStrategySseEvent } from "@/lib/strategy-stream";
import { strategyService } from "@/services/strategy.service";

export { applyStrategySseEvent };

export type StrategyConnectionState =
  | "idle"
  | "connecting"
  | "streaming"
  | "reconnecting"
  | "disconnected";

export function useStrategyExecutions(jobId?: string) {
  return useQuery({
    queryKey: queryKeys.strategy.list(jobId),
    queryFn: ({ signal }) => strategyService.listExecutions(jobId, signal),
    enabled: Boolean(jobId),
    staleTime: 15_000,
    retry: false,
  });
}

export function useStrategyAgentSession() {
  const queryClient = useQueryClient();
  const [execution, setExecution] = useState<StrategyExecutionSnapshot | null>(null);
  const [streamedSubject, setStreamedSubject] = useState("");
  const [streamedEmailBody, setStreamedEmailBody] = useState("");
  const [streamProvider, setStreamProvider] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [connectionState, setConnectionState] = useState<StrategyConnectionState>("idle");
  const [streamError, setStreamError] = useState<string | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const activeStreamIdRef = useRef<string | null>(null);
  const startPromiseRef = useRef<Promise<StrategyExecutionSnapshot> | null>(null);

  const stopStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    activeStreamIdRef.current = null;
    setIsStreaming(false);
    setConnectionState("idle");
  }, []);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      activeStreamIdRef.current = null;
    };
  }, []);

  const connectStream = useCallback(
    async (executionId: string) => {
      // Prevent duplicate SSE subscriptions for the same active execution.
      if (activeStreamIdRef.current === executionId && streamAbortRef.current) {
        return;
      }

      stopStream();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      activeStreamIdRef.current = executionId;
      setIsStreaming(true);
      setConnectionState("connecting");
      setStreamError(null);

      await strategyService.subscribeToStream(
        executionId,
        {
          onEvent: (event) => {
            if (event.type === "heartbeat") return;

            setConnectionState("streaming");

            if (event.type === "content_delta") {
              if (event.field === "email_subject") {
                setStreamedSubject(event.accumulated);
                setStreamProvider(event.provider ?? null);
              } else if (event.field === "email_body") {
                setStreamedEmailBody(event.accumulated);
                setStreamProvider(event.provider ?? null);
              }
              return;
            }

            setExecution((prev) => applyStrategySseEvent(prev, event));

            if (
              event.type === "approval_required" ||
              event.type === "execution_completed"
            ) {
              setIsStreaming(false);
              setConnectionState("idle");
              activeStreamIdRef.current = null;
              void queryClient.invalidateQueries({ queryKey: queryKeys.strategy.all });
            } else if (event.type === "execution_error") {
              setStreamError(event.message);
              setIsStreaming(false);
              setConnectionState("disconnected");
              activeStreamIdRef.current = null;
            }
          },
          onError: (err) => {
            setStreamError(err.message);
            setIsStreaming(false);
            setConnectionState("disconnected");
            activeStreamIdRef.current = null;
          },
          onClose: () => {
            setIsStreaming(false);
            setConnectionState("idle");
            activeStreamIdRef.current = null;
          },
        },
        controller.signal,
      );
    },
    [queryClient, stopStream],
  );

  const startMutation = useMutation({
    retry: false,
    mutationFn: async (input: StartStrategyRequest) => {
      if (startPromiseRef.current) {
        return startPromiseRef.current;
      }
      const promise = strategyService.startExecution(input).finally(() => {
        startPromiseRef.current = null;
      });
      startPromiseRef.current = promise;
      return promise;
    },
    onSuccess: (initial) => {
      setExecution(initial);
      setStreamedSubject(initial.emailDraft?.subject ?? "");
      setStreamedEmailBody(initial.emailDraft?.body ?? "");
      setStreamProvider(initial.emailDraft?.provider ?? null);
      setStreamError(initial.errorMessage);
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategy.all });
      if (initial.status === "running") {
        void connectStream(initial.id);
      }
    },
  });

  const attachToExecution = useCallback(
    async (executionId: string) => {
      const snapshot = await strategyService.getExecution(executionId);
      setExecution(snapshot);
      setStreamedSubject(snapshot.emailDraft?.subject ?? "");
      setStreamedEmailBody(snapshot.emailDraft?.body ?? "");
      setStreamProvider(snapshot.emailDraft?.provider ?? null);
      setStreamError(snapshot.errorMessage);
      if (snapshot.status === "running") {
        void connectStream(executionId);
      }
      return snapshot;
    },
    [connectStream],
  );

  const clearExecution = useCallback(() => {
    stopStream();
    setExecution(null);
    setStreamedSubject("");
    setStreamedEmailBody("");
    setStreamProvider(null);
    setStreamError(null);
  }, [stopStream]);

  const approveMutation = useMutation({
    mutationFn: ({
      executionId,
      input,
    }: {
      executionId: string;
      input: ApproveStrategyRequest;
    }) => strategyService.approveExecution(executionId, input),
    onSuccess: (updated) => {
      setExecution(updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategy.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.detail(updated.jobId) });
    },
  });

  const regenerateEmailMutation = useMutation({
    mutationFn: ({
      executionId,
      input,
    }: {
      executionId: string;
      input: RegenerateStrategyEmailRequest;
    }) => strategyService.regenerateEmail(executionId, input),
    onSuccess: (updated) => {
      setExecution(updated);
      setStreamedSubject(updated.emailDraft?.subject ?? "");
      setStreamedEmailBody(updated.emailDraft?.body ?? "");
      setStreamProvider(updated.emailDraft?.provider ?? null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategy.all });
    },
  });

  return {
    execution,
    streamedSubject,
    streamedEmailBody,
    streamProvider,
    isStreaming,
    connectionState,
    streamError,
    startStrategy: startMutation.mutateAsync,
    isStarting: startMutation.isPending,
    attachToExecution,
    reconnectStream: connectStream,
    clearExecution,
    approveStrategy: approveMutation.mutateAsync,
    isApproving: approveMutation.isPending,
    regenerateEmail: regenerateEmailMutation.mutateAsync,
    isRegeneratingEmail: regenerateEmailMutation.isPending,
    stopStream,
  };
}
