"use client";

import type {
  ComposioConnectRequest,
  ComposioExecuteToolRequest,
  ComposioGmailConnectRequest,
  ComposioGmailVerifyRequest,
  ComposioSearchToolsRequest,
} from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { composioService } from "@/services/composio.service";

const FEATURED_TOOLKITS = ["github", "googlecalendar", "notion", "slack", "linear", "gmail"];

export function useComposioStatus() {
  return useQuery({
    queryKey: queryKeys.composio.status,
    queryFn: ({ signal }) => composioService.getStatus(FEATURED_TOOLKITS, signal),
    staleTime: 30_000,
  });
}

export function useComposioGmailStatus() {
  return useQuery({
    queryKey: queryKeys.composio.gmailStatus,
    queryFn: ({ signal }) => composioService.getGmailStatus(signal),
    staleTime: 30_000,
  });
}

export function useConnectComposioToolkit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ComposioConnectRequest) => composioService.connectToolkit(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.gmailStatus });
    },
  });
}

export function useConnectComposioGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ComposioGmailConnectRequest = {}) => composioService.connectGmail(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.gmailStatus });
    },
  });
}

export function useVerifyComposioGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ComposioGmailVerifyRequest = {}) =>
      composioService.verifyGmailConnection(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.gmailStatus });
    },
  });
}

export function useDisconnectComposioGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => composioService.disconnectGmail(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.status });
      void queryClient.invalidateQueries({ queryKey: queryKeys.composio.gmailStatus });
    },
  });
}

export function useSearchComposioTools() {
  return useMutation({
    mutationFn: (input: ComposioSearchToolsRequest) => composioService.searchTools(input),
  });
}

export function useExecuteComposioTool() {
  return useMutation({
    mutationFn: (input: ComposioExecuteToolRequest) => composioService.executeTool(input),
  });
}
