import type {
  CreateReferralRequest,
  ExtractedReferralData,
  PaginatedReferralsResponse,
  ReferralContactDTO,
  ReferralSuggestionsResponse,
  UpdateReferralRequest,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export interface ReferralsQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  company?: string;
}

function buildQueryString(params: ReferralsQueryParams): string {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.company?.trim()) qs.set("company", params.company.trim());
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const referralsService = {
  list(
    params: ReferralsQueryParams = {},
    signal?: AbortSignal,
  ): Promise<PaginatedReferralsResponse> {
    return apiClient.get<PaginatedReferralsResponse>(`/api/referrals${buildQueryString(params)}`, {
      signal,
    });
  },

  suggest(
    params: { company: string; role?: string; jobId?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<ReferralSuggestionsResponse> {
    const qs = new URLSearchParams();
    qs.set("company", params.company.trim());
    if (params.role?.trim()) qs.set("role", params.role.trim());
    if (params.jobId?.trim()) qs.set("jobId", params.jobId.trim());
    if (params.limit) qs.set("limit", String(params.limit));
    return apiClient.get<ReferralSuggestionsResponse>(
      `/api/referrals/suggestions?${qs.toString()}`,
      { signal },
    );
  },

  async getById(id: string, signal?: AbortSignal): Promise<ReferralContactDTO> {
    const res = await apiClient.get<{ referral: ReferralContactDTO }>(
      `/api/referrals/${encodeURIComponent(id)}`,
      { signal },
    );
    return res.referral;
  },

  async create(input: CreateReferralRequest): Promise<ReferralContactDTO> {
    const res = await apiClient.post<{ referral: ReferralContactDTO }>("/api/referrals", input);
    return res.referral;
  },

  async update(id: string, input: UpdateReferralRequest): Promise<ReferralContactDTO> {
    const res = await apiClient.put<{ referral: ReferralContactDTO }>(
      `/api/referrals/${encodeURIComponent(id)}`,
      input,
    );
    return res.referral;
  },

  remove(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/referrals/${encodeURIComponent(id)}`);
  },

  async extractFromText(text: string): Promise<ExtractedReferralData> {
    const res = await apiClient.post<{ extracted: ExtractedReferralData }>(
      "/api/referrals/extract/text",
      { text },
    );
    return res.extracted;
  },

  async extractFromScreenshot(file: File): Promise<ExtractedReferralData> {
    const formData = new FormData();
    formData.append("screenshot", file);
    const res = await apiClient.post<{ extracted: ExtractedReferralData }>(
      "/api/referrals/extract/screenshot",
      formData,
    );
    return res.extracted;
  },
};
