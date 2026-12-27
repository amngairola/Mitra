import type {
  CreateReferralRequest,
  DuplicateMatchReason,
  ExtractedReferralData,
  ListReferralsQuery,
  PaginatedReferralsResponse,
  ReferralContactDTO,
  UpdateReferralRequest,
} from "@applyflow/shared";
import type {
  ReferralContactEntity,
  ReferralsRepository,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import { extractTextFromScreenshot, type OcrEngine } from "../../utils/ocr.js";
import {
  extractReferralFromText,
  normalizeEmail,
  normalizeLinkedInUrl,
  normalizeTextKey,
} from "../../utils/referralExtractor.js";

function toReferralDTO(entity: ReferralContactEntity): ReferralContactDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    name: entity.name,
    company: entity.company,
    designation: entity.designation,
    email: entity.email,
    linkedinUrl: entity.linkedinUrl,
    notes: entity.notes,
    sourceType: entity.sourceType,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export class DuplicateReferralError extends AppError {
  public readonly matchReason: DuplicateMatchReason;
  public readonly existingContact: Pick<
    ReferralContactDTO,
    "id" | "name" | "company" | "designation" | "email" | "linkedinUrl" | "notes"
  >;

  constructor(matchReason: DuplicateMatchReason, existing: ReferralContactEntity) {
    const reasonText =
      matchReason === "EMAIL"
        ? "email address"
        : matchReason === "LINKEDIN_URL"
          ? "LinkedIn URL"
          : "company and name";
    super(
      409,
      "DUPLICATE_REFERRAL",
      `A referral contact with the same ${reasonText} already exists.`,
    );
    this.matchReason = matchReason;
    this.existingContact = {
      id: existing.id,
      name: existing.name,
      company: existing.company,
      designation: existing.designation,
      email: existing.email,
      linkedinUrl: existing.linkedinUrl,
      notes: existing.notes,
    };
  }
}

export class ReferralsService {
  constructor(
    private readonly repo: ReferralsRepository,
    private readonly ocrEngine: OcrEngine,
  ) {}

  private async ensureNoDuplicate(
    userId: string,
    candidate: {
      name: string;
      company: string;
      email: string | null;
      linkedinUrl: string | null;
    },
    excludeId?: string,
  ): Promise<void> {
    const allContacts = await this.repo.findAllForDuplicateCheck(userId);
    const others = excludeId ? allContacts.filter((item) => item.id !== excludeId) : allContacts;

    const targetEmail = normalizeEmail(candidate.email);
    const targetLinkedin = normalizeLinkedInUrl(candidate.linkedinUrl);
    const targetCompany = normalizeTextKey(candidate.company);
    const targetName = normalizeTextKey(candidate.name);

    // Priority 1: Normalized email match
    if (targetEmail) {
      const emailMatch = others.find((c) => normalizeEmail(c.email) === targetEmail);
      if (emailMatch) throw new DuplicateReferralError("EMAIL", emailMatch);
    }

    // Priority 2: Normalized LinkedIn URL match
    if (targetLinkedin) {
      const linkedinMatch = others.find(
        (c) => normalizeLinkedInUrl(c.linkedinUrl) === targetLinkedin,
      );
      if (linkedinMatch) throw new DuplicateReferralError("LINKEDIN_URL", linkedinMatch);
    }

    // Priority 3: Company + normalized name fallback (never name alone!)
    if (targetCompany && targetName) {
      const companyNameMatch = others.find(
        (c) =>
          normalizeTextKey(c.company) === targetCompany && normalizeTextKey(c.name) === targetName,
      );
      if (companyNameMatch) throw new DuplicateReferralError("COMPANY_AND_NAME", companyNameMatch);
    }
  }

  async create(userId: string, input: CreateReferralRequest): Promise<ReferralContactDTO> {
    const normalizedEmail = normalizeEmail(input.email);
    await this.ensureNoDuplicate(userId, {
      name: input.name,
      company: input.company,
      email: normalizedEmail,
      linkedinUrl: input.linkedinUrl ?? null,
    });

    const created = await this.repo.create(userId, {
      name: input.name,
      company: input.company,
      designation: input.designation ?? null,
      email: normalizedEmail,
      linkedinUrl: input.linkedinUrl ?? null,
      notes: input.notes ?? null,
      sourceType: input.sourceType,
    });
    return toReferralDTO(created);
  }

  async list(userId: string, query: ListReferralsQuery): Promise<PaginatedReferralsResponse> {
    const { referrals, companies, total } = await this.repo.list(userId, {
      page: query.page,
      limit: query.limit,
      search: query.search,
      company: query.company,
    });

    return {
      referrals: referrals.map(toReferralDTO),
      companies,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getById(userId: string, id: string): Promise<ReferralContactDTO> {
    const contact = await this.repo.findById(userId, id);
    if (!contact) {
      throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found");
    }
    return toReferralDTO(contact);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateReferralRequest,
  ): Promise<ReferralContactDTO> {
    const existing = await this.repo.findById(userId, id);
    if (!existing) {
      throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found");
    }

    const nextName = input.name ?? existing.name;
    const nextCompany = input.company ?? existing.company;
    const nextEmail = input.email !== undefined ? normalizeEmail(input.email) : existing.email;
    const nextLinkedin =
      input.linkedinUrl !== undefined ? (input.linkedinUrl ?? null) : existing.linkedinUrl;

    await this.ensureNoDuplicate(
      userId,
      {
        name: nextName,
        company: nextCompany,
        email: nextEmail,
        linkedinUrl: nextLinkedin,
      },
      id,
    );

    const patch: Partial<
      Omit<ReferralContactEntity, "id" | "userId" | "createdAt" | "updatedAt">
    > = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.company !== undefined) patch.company = input.company;
    if (input.designation !== undefined) patch.designation = input.designation ?? null;
    if (input.email !== undefined) patch.email = nextEmail;
    if (input.linkedinUrl !== undefined) patch.linkedinUrl = nextLinkedin;
    if (input.notes !== undefined) patch.notes = input.notes ?? null;
    if (input.sourceType !== undefined) patch.sourceType = input.sourceType;

    const updated = await this.repo.update(userId, id, patch);
    if (!updated) {
      throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found");
    }
    return toReferralDTO(updated);
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(userId, id);
    if (!deleted) {
      throw new AppError(404, "REFERRAL_NOT_FOUND", "Referral contact not found");
    }
  }

  extractFromText(text: string): ExtractedReferralData {
    return extractReferralFromText(text, "TEXT");
  }

  async extractFromScreenshot(buffer: Buffer): Promise<ExtractedReferralData> {
    const text = await extractTextFromScreenshot(buffer, this.ocrEngine);
    return extractReferralFromText(text, "SCREENSHOT");
  }
}
