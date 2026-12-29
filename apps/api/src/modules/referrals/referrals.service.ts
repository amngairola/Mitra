import type {
  CreateReferralRequest,
  DuplicateMatchReason,
  ExtractedReferralData,
  ListReferralsQuery,
  PaginatedReferralsResponse,
  ReferralContactDTO,
  ReferralSuggestionDTO,
  ReferralSuggestionsQuery,
  ReferralSuggestionsResponse,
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

function normalizeCompanyCore(raw: string): string {
  return normalizeTextKey(raw)
    .replace(/\b(pvt|private|ltd|limited|inc|incorporated|llc|llp|corp|corporation|co|technologies|technology|tech|labs|solutions|systems)\b/g, " ")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractRoleKeywords(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return raw
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !["and", "the", "for", "with", "role", "intern"].includes(w));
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

  async suggestMatches(
    userId: string,
    query: ReferralSuggestionsQuery,
  ): Promise<ReferralSuggestionsResponse> {
    const allContacts = await this.repo.findAllForDuplicateCheck(userId);
    const targetExact = normalizeTextKey(query.company);
    const targetCore = normalizeCompanyCore(query.company);
    const roleKeywords = extractRoleKeywords(query.role);

    const matched: ReferralSuggestionDTO[] = [];

    for (const contact of allContacts) {
      const contactExact = normalizeTextKey(contact.company);
      const contactCore = normalizeCompanyCore(contact.company);

      const isExact = Boolean(targetExact && contactExact === targetExact);
      const isCoreMatch = Boolean(
        !isExact &&
          targetCore &&
          contactCore &&
          (contactCore === targetCore ||
            (contactCore.length >= 4 && targetCore.includes(contactCore)) ||
            (targetCore.length >= 4 && contactCore.includes(targetCore))),
      );

      if (!isExact && !isCoreMatch) continue;

      let score = isExact ? 120 : 65;
      const matchReasons: string[] = [
        isExact ? "Exact company match" : "Associated company match",
      ];

      if (contact.designation) {
        const desLower = contact.designation.toLowerCase();
        const overlap = roleKeywords.filter((kw) => desLower.includes(kw));
        if (overlap.length > 0) {
          score += 25;
          matchReasons.push("Relevant role/department match");
        } else if (/(recruit|talent|hr|hiring|engineering|manager|lead|founder)/i.test(desLower)) {
          score += 15;
          matchReasons.push("Hiring/engineering contact");
        } else {
          score += 5;
        }
      }

      if (contact.email) {
        score += 15;
        matchReasons.push("Email available");
      }
      if (contact.linkedinUrl) {
        score += 10;
        matchReasons.push("LinkedIn profile available");
      }
      if (contact.notes?.trim()) {
        score += 10;
        matchReasons.push("Saved referral context");
      }

      matched.push({
        id: contact.id,
        name: contact.name,
        company: contact.company,
        designation: contact.designation,
        email: contact.email,
        linkedinUrl: contact.linkedinUrl,
        notes: contact.notes,
        sourceType: contact.sourceType,
        matchType: isExact ? "exact_company" : "company_match",
        matchReasons,
        score,
      });
    }

    matched.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    const limited = matched.slice(0, query.limit);

    return {
      company: query.company.trim(),
      suggestions: limited,
      total: matched.length,
    };
  }
}
