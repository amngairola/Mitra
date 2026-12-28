import type {
  CreateJobRequest,
  ExtractedJobData,
  JobDTO,
  JobEmailStatus,
  JobStatus,
  ListJobsQuery,
  PaginatedJobsResponse,
  UpdateJobRequest,
} from "@applyflow/shared";
import type {
  GmailMessageLogEntity,
  GmailRepository,
  JobEntity,
  JobsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import {
  extractJobDetailsFromText,
  extractJobFromHtml,
  extractJobFromText,
} from "../../utils/jobExtractor.js";
import { extractTextFromScreenshot, type OcrEngine } from "../../utils/ocr.js";
import type { PublicUrlFetcher } from "../../utils/urlSafety.js";

function normalizeJobKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeJobUrl(raw: string | null | undefined): string {
  if (!raw?.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "").toLowerCase();
  } catch {
    return raw.trim().replace(/\/+$/, "").toLowerCase();
  }
}

function summarizeJobEmails(logs: GmailMessageLogEntity[]) {
  let draftCount = 0;
  let sentCount = 0;
  let lastEmailAt: Date | null = null;
  for (const log of logs) {
    if (log.action === "SENT") sentCount += 1;
    else draftCount += 1;
    if (!lastEmailAt || log.createdAt > lastEmailAt) {
      lastEmailAt = log.createdAt;
    }
  }
  const emailStatus: JobEmailStatus = sentCount > 0 ? "SENT" : draftCount > 0 ? "DRAFT" : "NOT_SENT";
  return {
    emailStatus,
    emailDraftCount: draftCount,
    emailSentCount: sentCount,
    lastEmailAt: lastEmailAt ? lastEmailAt.toISOString() : null,
  };
}

function toJobDTO(entity: JobEntity, logs: GmailMessageLogEntity[] = []): JobDTO {
  const emailSummary = summarizeJobEmails(logs);
  const extractedDetails = extractJobDetailsFromText(entity.description, entity.jobUrl ?? "");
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
    extractedDetails,
    ...emailSummary,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export class JobsService {
  constructor(
    private readonly repo: JobsRepository,
    private readonly ocrEngine: OcrEngine,
    private readonly urlFetcher: PublicUrlFetcher,
    private readonly gmailRepo?: GmailRepository,
  ) {}

  private async ensureNoDuplicateJob(
    userId: string,
    company: string,
    role: string,
    jobUrl: string | null | undefined,
  ): Promise<void> {
    const targetCompany = normalizeJobKey(company);
    const targetRole = normalizeJobKey(role);
    const targetUrl = normalizeJobUrl(jobUrl);

    const limit = 100;
    for (let page = 1; page <= 10; page += 1) {
      const existing = await this.repo.list(userId, {
        page,
        limit,
        sort: "newest",
      });

      const match = existing.jobs.find((job) => {
        if (targetUrl && normalizeJobUrl(job.jobUrl) === targetUrl) return true;
        return normalizeJobKey(job.company) === targetCompany && normalizeJobKey(job.role) === targetRole;
      });

      if (match) {
        throw new AppError(
          409,
          "DUPLICATE_JOB",
          `You already saved "${match.role}" at ${match.company}. Open the existing job instead of creating a duplicate.`,
        );
      }

      if (existing.jobs.length < limit) {
        break;
      }
    }
  }

  async create(userId: string, input: CreateJobRequest): Promise<JobDTO> {
    await this.ensureNoDuplicateJob(userId, input.company, input.role, input.jobUrl);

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

    const allLogs = this.gmailRepo?.listLogs ? await this.gmailRepo.listLogs(userId, 100) : [];
    const logsByJobId = new Map<string, GmailMessageLogEntity[]>();
    for (const log of allLogs) {
      if (!log.jobId) continue;
      const list = logsByJobId.get(log.jobId) ?? [];
      list.push(log);
      logsByJobId.set(log.jobId, list);
    }

    return {
      jobs: jobs.map((job) => toJobDTO(job, logsByJobId.get(job.id) ?? [])),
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
    const jobLogs = this.gmailRepo?.listLogs ? await this.gmailRepo.listLogs(userId, 100, id) : [];
    return toJobDTO(job, jobLogs);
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
