"use client";

import type { CreateGmailDraftRequest, SendGmailEmailRequest } from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { gmailService } from "@/services/gmail.service";

export function useGmailStatus() {
  return useQuery({
    queryKey: queryKeys.gmail.status,
    queryFn: ({ signal }) => gmailService.getStatus(signal),
    staleTime: QUERY_CACHE_POLICY.gmailStatus.staleTime,
    gcTime: QUERY_CACHE_POLICY.gmailStatus.gcTime,
  });
}

export function useGmailLogs(jobId?: string) {
  return useQuery({
    queryKey: jobId ? [...queryKeys.gmail.logs, { jobId }] : queryKeys.gmail.logs,
    queryFn: ({ signal }) => gmailService.listLogs(jobId, signal),
    staleTime: QUERY_CACHE_POLICY.gmailLogs.staleTime,
    gcTime: QUERY_CACHE_POLICY.gmailLogs.gcTime,
  });
}

export function useCreateGmailDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGmailDraftRequest) => gmailService.createDraft(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.gmail.logs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useSendGmailEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SendGmailEmailRequest) => gmailService.sendEmail(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.gmail.logs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useDisconnectGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => gmailService.disconnect(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.gmail.status });
    },
  });
}
