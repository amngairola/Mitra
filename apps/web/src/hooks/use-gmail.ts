"use client";

import type { CreateGmailDraftRequest, SendGmailEmailRequest } from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { gmailService } from "@/services/gmail.service";

export function useGmailStatus() {
  return useQuery({
    queryKey: queryKeys.gmail.status,
    queryFn: () => gmailService.getStatus(),
  });
}

export function useGmailLogs() {
  return useQuery({
    queryKey: queryKeys.gmail.logs,
    queryFn: () => gmailService.listLogs(),
  });
}

export function useCreateGmailDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGmailDraftRequest) => gmailService.createDraft(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.gmail.logs });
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
