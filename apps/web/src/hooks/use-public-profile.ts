"use client";

import type {
  PublicProfileMeResponse,
  UpsertPublicProfileRequest,
} from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { publicProfileService } from "@/services/public-profile.service";

export function usePublicProfileSettings() {
  return useQuery({
    queryKey: queryKeys.publicProfile.me,
    queryFn: ({ signal }) => publicProfileService.getMe(signal),
    staleTime: QUERY_CACHE_POLICY.publicProfile.staleTime,
    gcTime: QUERY_CACHE_POLICY.publicProfile.gcTime,
  });
}

export function usePublicProfilePreview() {
  return useQuery({
    queryKey: queryKeys.publicProfile.preview,
    queryFn: ({ signal }) => publicProfileService.getPreview(signal),
    staleTime: 0,
    gcTime: QUERY_CACHE_POLICY.publicProfile.gcTime,
  });
}

export function useCheckPublicSlug(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.publicProfile.checkSlug(slug),
    queryFn: ({ signal }) => publicProfileService.checkSlug(slug, signal),
    enabled: enabled && slug.trim().length >= 3,
    staleTime: 15_000,
    retry: false,
  });
}

export function useSavePublicProfileSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpsertPublicProfileRequest) => publicProfileService.saveSettings(input),
    onSuccess: (settings) => {
      queryClient.setQueryData<PublicProfileMeResponse>(queryKeys.publicProfile.me, (prev) =>
        prev
          ? { ...prev, settings, suggestedSlug: settings.slug }
          : { settings, suggestedSlug: settings.slug },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile.preview });
    },
  });
}

export function useSyncPublicProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => publicProfileService.sync(),
    onSuccess: (res) => {
      queryClient.setQueryData<PublicProfileMeResponse>(queryKeys.publicProfile.me, (prev) =>
        prev
          ? {
              ...prev,
              settings: res.settings,
              suggestedSlug: res.settings.slug,
              completeness: res.completeness,
            }
          : {
              settings: res.settings,
              suggestedSlug: res.settings.slug,
              completeness: res.completeness,
            },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile.preview });
    },
  });
}

export function usePublishPublicProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => publicProfileService.publish(),
    onSuccess: (settings) => {
      queryClient.setQueryData<PublicProfileMeResponse>(queryKeys.publicProfile.me, (prev) =>
        prev ? { ...prev, settings } : { settings, suggestedSlug: settings.slug },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile.preview });
    },
  });
}

export function useUnpublishPublicProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => publicProfileService.unpublish(),
    onSuccess: (settings) => {
      queryClient.setQueryData<PublicProfileMeResponse>(queryKeys.publicProfile.me, (prev) =>
        prev ? { ...prev, settings } : { settings, suggestedSlug: settings.slug },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile.preview });
    },
  });
}
