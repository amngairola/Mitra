"use client";

import type { CreateJobRequest, JobStatus, UpdateJobRequest } from "@applyflow/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { jobsService, type JobsQueryParams } from "@/services/jobs.service";

function normalizeJobsParams(params: JobsQueryParams): JobsQueryParams {
  const normalized: JobsQueryParams = {};
  if (params.page !== undefined) normalized.page = params.page;
  if (params.limit !== undefined) normalized.limit = params.limit;
  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) normalized.search = trimmedSearch;
  if (params.status) normalized.status = params.status;
  if (params.sort) normalized.sort = params.sort;
  return normalized;
}

export function useJobs(params: JobsQueryParams = {}) {
  const normalized = normalizeJobsParams(params);
  return useQuery({
    queryKey: queryKeys.jobs.list(normalized as Record<string, unknown>),
    queryFn: ({ signal }) => jobsService.list(normalized, signal),
    staleTime: QUERY_CACHE_POLICY.jobs.staleTime,
    gcTime: QUERY_CACHE_POLICY.jobs.gcTime,
    placeholderData: keepPreviousData,
  });
}

export function useJob(id: string) {
  return useQuery({
    queryKey: queryKeys.jobs.detail(id),
    queryFn: ({ signal }) => jobsService.getById(id, signal),
    enabled: Boolean(id),
    staleTime: QUERY_CACHE_POLICY.jobs.staleTime,
    gcTime: QUERY_CACHE_POLICY.jobs.gcTime,
  });
}

export function useCreateJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateJobRequest) => jobsService.create(input),
    onSuccess: (created) => {
      queryClient.setQueryData(queryKeys.jobs.detail(created.id), created);
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useUpdateJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateJobRequest }) =>
      jobsService.update(id, data),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.jobs.detail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useUpdateJobStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: JobStatus }) =>
      jobsService.updateStatus(id, status),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.jobs.detail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useDeleteJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => jobsService.remove(id),
    onSuccess: (_void, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.jobs.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useExtractJobText() {
  return useMutation({
    mutationFn: (text: string) => jobsService.extractFromText(text),
  });
}

export function useExtractJobUrl() {
  return useMutation({
    mutationFn: (url: string) => jobsService.extractFromUrl(url),
  });
}

export function useExtractJobScreenshot() {
  return useMutation({
    mutationFn: (file: File) => jobsService.extractFromScreenshot(file),
  });
}
