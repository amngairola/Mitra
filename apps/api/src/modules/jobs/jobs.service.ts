import type {
  CreateJobRequest,
  ExtractedJobData,
  JobDTO,
  JobStatus,
  ListJobsQuery,
  PaginatedJobsResponse,
  UpdateJobRequest,
} from "@applyflow/shared";
import type { JobEntity, JobsRepository } from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { extractJobFromHtml, extractJobFromText } from "../../utils/jobExtractor.js";
import { extractTextFromScreenshot, type OcrEngine } from "../../utils/ocr.js";
import type { PublicUrlFetcher } from "../../utils/urlSafety.js";

function toJobDTO(entity: JobEntity): JobDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    company: entity.company,
    role: entity.role,
    description: entity.description,
    location: entity.location,
    employmentType: entity.employmentType,
    experienceLevel: entity.experienceLevel,
    salaryRange: entity.salaryRange,
    jobUrl: entity.jobUrl,
    sourceType: entity.sourceType,
    status: entity.status,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export class JobsService {
  constructor(
    private readonly repo: JobsRepository,
    private readonly ocrEngine: OcrEngine,
    private readonly urlFetcher: PublicUrlFetcher,
  ) {}

  async create(userId: string, input: CreateJobRequest): Promise<JobDTO> {
    const created = await this.repo.create(userId, {
      company: input.company,
      role: input.role,
      description: input.description,
      location: input.location ?? null,
      employmentType: input.employmentType ?? null,
      experienceLevel: input.experienceLevel ?? null,
      salaryRange: input.salaryRange ?? null,
      jobUrl: input.jobUrl ?? null,
      sourceType: input.sourceType,
      status: input.status,
    });
    return toJobDTO(created);
  }

  async list(userId: string, query: ListJobsQuery): Promise<PaginatedJobsResponse> {
    const { jobs, total, statusCounts } = await this.repo.list(userId, {
      page: query.page,
      limit: query.limit,
      search: query.search,
      status: query.status,
      sort: query.sort,
    });

    return {
      jobs: jobs.map(toJobDTO),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      statusCounts,
    };
  }

  async getById(userId: string, id: string): Promise<JobDTO> {
    const job = await this.repo.findById(userId, id);
    if (!job) {
      throw new AppError(404, "JOB_NOT_FOUND", "Job not found");
    }
    return toJobDTO(job);
  }

  async update(userId: string, id: string, input: UpdateJobRequest): Promise<JobDTO> {
    const patch: Partial<Omit<JobEntity, "id" | "userId" | "createdAt" | "updatedAt">> = {};
    if (input.company !== undefined) patch.company = input.company;
    if (input.role !== undefined) patch.role = input.role;
    if (input.description !== undefined) patch.description = input.description;
    if (input.location !== undefined) patch.location = input.location ?? null;
    if (input.employmentType !== undefined) patch.employmentType = input.employmentType ?? null;
    if (input.experienceLevel !== undefined) patch.experienceLevel = input.experienceLevel ?? null;
    if (input.salaryRange !== undefined) patch.salaryRange = input.salaryRange ?? null;
    if (input.jobUrl !== undefined) patch.jobUrl = input.jobUrl ?? null;
    if (input.sourceType !== undefined) patch.sourceType = input.sourceType;
    if (input.status !== undefined) patch.status = input.status;

    const updated = await this.repo.update(userId, id, patch);
    if (!updated) {
      throw new AppError(404, "JOB_NOT_FOUND", "Job not found");
    }
    return toJobDTO(updated);
  }

  async updateStatus(userId: string, id: string, status: JobStatus): Promise<JobDTO> {
    const updated = await this.repo.update(userId, id, { status });
    if (!updated) {
      throw new AppError(404, "JOB_NOT_FOUND", "Job not found");
    }
    return toJobDTO(updated);
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(userId, id);
    if (!deleted) {
      throw new AppError(404, "JOB_NOT_FOUND", "Job not found");
    }
  }

  extractFromText(text: string): ExtractedJobData {
    return extractJobFromText(text, "TEXT");
  }

  async extractFromScreenshot(buffer: Buffer): Promise<ExtractedJobData> {
    const text = await extractTextFromScreenshot(buffer, this.ocrEngine);
    return extractJobFromText(text, "SCREENSHOT");
  }

  async extractFromUrl(url: string): Promise<ExtractedJobData> {
    const { html, finalUrl } = await this.urlFetcher(url);
    return extractJobFromHtml(html, finalUrl);
  }
}
