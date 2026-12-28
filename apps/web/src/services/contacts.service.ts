import type {
  DiscoverContactsRequest,
  DiscoverContactsResponse,
  DiscoveredContactDTO,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const contactsService = {
  async list(
    params?: { company?: string; jobId?: string },
    signal?: AbortSignal,
  ): Promise<DiscoveredContactDTO[]> {
    const qs = new URLSearchParams();
    if (params?.company) qs.set("company", params.company);
    if (params?.jobId) qs.set("jobId", params.jobId);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await apiClient.get<{ contacts: DiscoveredContactDTO[] }>(
      `/api/contacts${suffix}`,
      { signal },
    );
    return res.contacts;
  },

  discover(input: DiscoverContactsRequest): Promise<DiscoverContactsResponse> {
    return apiClient.post<DiscoverContactsResponse>("/api/contacts/discover", input);
  },
};
