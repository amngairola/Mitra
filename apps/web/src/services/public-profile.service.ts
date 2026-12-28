import type {
  PublicProfileCheckSlugResponse,
  PublicProfileMeResponse,
  PublicProfileOwnerPreviewResponse,
  PublicProfileSettingsDTO,
  PublicProfileSyncResponse,
  UpsertPublicProfileRequest,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const publicProfileService = {
  getMe(signal?: AbortSignal): Promise<PublicProfileMeResponse> {
    return apiClient.get<PublicProfileMeResponse>("/api/public-profile/me", { signal });
  },

  async saveSettings(input: UpsertPublicProfileRequest): Promise<PublicProfileSettingsDTO> {
    const res = await apiClient.put<{ settings: PublicProfileSettingsDTO }>(
      "/api/public-profile/me",
      input,
    );
    return res.settings;
  },

  sync(): Promise<PublicProfileSyncResponse> {
    return apiClient.post<PublicProfileSyncResponse>("/api/public-profile/sync");
  },

  checkSlug(slug: string, signal?: AbortSignal): Promise<PublicProfileCheckSlugResponse> {
    return apiClient.get<PublicProfileCheckSlugResponse>(
      `/api/public-profile/check-slug/${encodeURIComponent(slug)}`,
      { signal },
    );
  },

  getPreview(signal?: AbortSignal): Promise<PublicProfileOwnerPreviewResponse> {
    return apiClient.get<PublicProfileOwnerPreviewResponse>("/api/public-profile/preview", {
      signal,
    });
  },

  async publish(): Promise<PublicProfileSettingsDTO> {
    const res = await apiClient.post<{ settings: PublicProfileSettingsDTO }>(
      "/api/public-profile/publish",
    );
    return res.settings;
  },

  async unpublish(): Promise<PublicProfileSettingsDTO> {
    const res = await apiClient.post<{ settings: PublicProfileSettingsDTO }>(
      "/api/public-profile/unpublish",
    );
    return res.settings;
  },
};
