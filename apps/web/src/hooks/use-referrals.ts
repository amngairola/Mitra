"use client";

import type { CreateReferralRequest, UpdateReferralRequest } from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { referralsService, type ReferralsQueryParams } from "@/services/referrals.service";

export function useReferrals(params: ReferralsQueryParams = {}) {
  return useQuery({
    queryKey: queryKeys.referrals.list(params as Record<string, unknown>),
    queryFn: () => referralsService.list(params),
  });
}

export function useReferral(id: string) {
  return useQuery({
    queryKey: queryKeys.referrals.detail(id),
    queryFn: () => referralsService.getById(id),
    enabled: Boolean(id),
  });
}

export function useCreateReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReferralRequest) => referralsService.create(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
    },
  });
}

export function useUpdateReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateReferralRequest }) =>
      referralsService.update(id, data),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.detail(updated.id) });
    },
  });
}

export function useDeleteReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => referralsService.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
    },
  });
}

export function useExtractReferralText() {
  return useMutation({
    mutationFn: (text: string) => referralsService.extractFromText(text),
  });
}

export function useExtractReferralScreenshot() {
  return useMutation({
    mutationFn: (file: File) => referralsService.extractFromScreenshot(file),
  });
}
