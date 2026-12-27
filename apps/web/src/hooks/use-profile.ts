"use client";

import type {
  CareerProfileResponse,
  CreateEducationRequest,
  CreateExperienceRequest,
  CreateProfessionalLinkRequest,
  CreateProfileMediaRequest,
  CreateProjectRequest,
  UpdateEducationRequest,
  UpdateExperienceRequest,
  UpdateProfessionalLinkRequest,
  UpdateProfileRequest,
  UpdateProjectRequest,
} from "@applyflow/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { profileService } from "@/services/profile.service";

export function useProfile() {
  return useQuery({
    queryKey: queryKeys.profile.current,
    queryFn: ({ signal }) => profileService.get(signal),
    staleTime: QUERY_CACHE_POLICY.profile.staleTime,
    gcTime: QUERY_CACHE_POLICY.profile.gcTime,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileRequest) => profileService.update(input),
    onSuccess: (updated) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev
          ? {
              ...prev,
              user: updated.user,
              profile: updated.profile,
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useUploadResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => profileService.uploadResume(file),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
  });
}

export function useCreateEducation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEducationRequest) => profileService.createEducation(input),
    onSuccess: (education) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, education: [...prev.education, education] } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useUpdateEducation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateEducationRequest }) =>
      profileService.updateEducation(id, data),
    onSuccess: (education) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev
          ? {
              ...prev,
              education: prev.education.map((e) => (e.id === education.id ? education : e)),
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useDeleteEducation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => profileService.deleteEducation(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, education: prev.education.filter((e) => e.id !== id) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectRequest) => profileService.createProject(input),
    onSuccess: (project) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, projects: [...prev.projects, project] } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateProjectRequest }) =>
      profileService.updateProject(id, data),
    onSuccess: (project) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev
          ? {
              ...prev,
              projects: prev.projects.map((p) => (p.id === project.id ? project : p)),
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => profileService.deleteProject(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, projects: prev.projects.filter((p) => p.id !== id) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useCreateExperience() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateExperienceRequest) => profileService.createExperience(input),
    onSuccess: (experience) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, experience: [...prev.experience, experience] } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useUpdateExperience() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateExperienceRequest }) =>
      profileService.updateExperience(id, data),
    onSuccess: (experience) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev
          ? {
              ...prev,
              experience: prev.experience.map((e) => (e.id === experience.id ? experience : e)),
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useDeleteExperience() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => profileService.deleteExperience(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, experience: prev.experience.filter((e) => e.id !== id) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useCreateProfileMedia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProfileMediaRequest) => profileService.createMedia(input),
    onSuccess: (media) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, media: [...prev.media, media] } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useDeleteProfileMedia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => profileService.deleteMedia(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, media: prev.media.filter((m) => m.id !== id) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useCreateProfessionalLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProfessionalLinkRequest) => profileService.createLink(input),
    onSuccess: (link) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, links: [...prev.links, link] } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useUpdateProfessionalLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateProfessionalLinkRequest }) =>
      profileService.updateLink(id, data),
    onSuccess: (link) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, links: prev.links.map((l) => (l.id === link.id ? link : l)) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useReorderProfessionalLinks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: string[]) => profileService.reorderLinks(orderedIds),
    onSuccess: (links) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, links } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}

export function useDeleteProfessionalLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => profileService.deleteLink(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, (prev) =>
        prev ? { ...prev, links: prev.links.filter((l) => l.id !== id) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.current });
    },
  });
}
