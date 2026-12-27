"use client";

import type { CreateReferralRequest, UpdateReferralRequest } from "@applyflow/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { referralsService, type ReferralsQueryParams } from "@/services/referrals.service";

function normalizeReferralsParams(params: ReferralsQueryParams): ReferralsQueryParams {
  const normalized: ReferralsQueryParams = {};
  if (params.page !== undefined) normalized.page = params.page;
  if (params.limit !== undefined) normalized.limit = params.limit;
  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) normalized.search = trimmedSearch;
  const trimmedCompany = params.company?.trim();
  if (trimmedCompany) normalized.company = trimmedCompany;
  return normalized;
}

export function useReferrals(params: ReferralsQueryParams = {}) {
  const normalized = normalizeReferralsParams(params);
  return useQuery({
    queryKey: queryKeys.referrals.list(normalized as Record<string, unknown>),
    queryFn: ({ signal }) => referralsService.list(normalized, signal),
    staleTime: QUERY_CACHE_POLICY.referrals.staleTime,
    gcTime: QUERY_CACHE_POLICY.referrals.gcTime,
    placeholderData: keepPreviousData,
  });
}

export function useReferral(id: string) {
  return useQuery({
    queryKey: queryKeys.referrals.detail(id),
    queryFn: ({ signal }) => referralsService.getById(id, signal),
    enabled: Boolean(id),
    staleTime: QUERY_CACHE_POLICY.referrals.staleTime,
    gcTime: QUERY_CACHE_POLICY.referrals.gcTime,
  });
}

export function useCreateReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReferralRequest) => referralsService.create(input),
    onSuccess: (created) => {
      queryClient.setQueryData(queryKeys.referrals.detail(created.id), created);
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useUpdateReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateReferralRequest }) =>
      referralsService.update(id, data),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.referrals.detail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useDeleteReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => referralsService.remove(id),
    onSuccess: (_void, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.referrals.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.referrals.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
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
