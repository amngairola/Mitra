import type {
  CreateJobRequest,
  ExtractedJobData,
  JobDTO,
  JobStatus,
  PaginatedJobsResponse,
  UpdateJobRequest,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export interface JobsQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: JobStatus;
  sort?: "newest" | "oldest";
}

function buildQueryString(params: JobsQueryParams): string {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status) qs.set("status", params.status);
  if (params.sort) qs.set("sort", params.sort);
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const jobsService = {
  list(params: JobsQueryParams = {}, signal?: AbortSignal): Promise<PaginatedJobsResponse> {
    return apiClient.get<PaginatedJobsResponse>(`/api/jobs${buildQueryString(params)}`, {
      signal,
    });
  },

  async getById(id: string, signal?: AbortSignal): Promise<JobDTO> {
    const res = await apiClient.get<{ job: JobDTO }>(`/api/jobs/${encodeURIComponent(id)}`, {
      signal,
    });
    return res.job;
  },

  async create(input: CreateJobRequest): Promise<JobDTO> {
    const res = await apiClient.post<{ job: JobDTO }>("/api/jobs", input);
    return res.job;
  },

  async update(id: string, input: UpdateJobRequest): Promise<JobDTO> {
    const res = await apiClient.put<{ job: JobDTO }>(`/api/jobs/${encodeURIComponent(id)}`, input);
    return res.job;
  },

  async updateStatus(id: string, status: JobStatus): Promise<JobDTO> {
    const res = await apiClient.patch<{ job: JobDTO }>(
      `/api/jobs/${encodeURIComponent(id)}/status`,
      { status },
    );
    return res.job;
  },

  remove(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/jobs/${encodeURIComponent(id)}`);
  },

  async extractFromText(text: string): Promise<ExtractedJobData> {
    const res = await apiClient.post<{ extracted: ExtractedJobData }>("/api/jobs/extract/text", {
      text,
    });
    return res.extracted;
  },

  async extractFromUrl(url: string): Promise<ExtractedJobData> {
    const res = await apiClient.post<{ extracted: ExtractedJobData }>("/api/jobs/extract/url", {
      url,
    });
    return res.extracted;
  },

  async extractFromScreenshot(file: File): Promise<ExtractedJobData> {
    const formData = new FormData();
    formData.append("screenshot", file);
    const res = await apiClient.post<{ extracted: ExtractedJobData }>(
      "/api/jobs/extract/screenshot",
      formData,
    );
    return res.extracted;
  },
};
