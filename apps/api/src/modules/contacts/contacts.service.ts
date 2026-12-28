import {
  type ContactVerificationStatus,
  type DiscoverContactsRequest,
  type DiscoverContactsResponse,
  type DiscoveredContactDTO,
} from "@applyflow/shared";
import * as cheerio from "cheerio";
import type {
  DiscoveredContactEntity,
  DiscoveredContactRepository,
  JobsRepository,
} from "../../repositories/contracts.js";
import type { PublicUrlFetcher } from "../../utils/urlSafety.js";

const JOB_BOARD_DOMAINS = new Set([
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "wellfound.com",
  "angel.co",
  "lever.co",
  "greenhouse.io",
  "boards.greenhouse.io",
  "jobs.lever.co",
  "workday.com",
  "myworkdayjobs.com",
  "ashbyhq.com",
  "jobs.ashbyhq.com",
  "smartrecruiters.com",
  "naukri.com",
  "internshala.com",
  "ziprecruiter.com",
  "monster.com",
  "dice.com",
  "ycombinator.com",
  "workatastartup.com",
]);

const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "sentry.io",
  "wixpress.com",
  "wix.com",
  "cloudflare.com",
  "googleapis.com",
  "w3.org",
  "schema.org",
]);

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,24}/g;

const FALLBACK_MESSAGE =
  "No publicly listed contacts found. You can still apply using the company's official careers email or job application link.";

function toDTO(entity: DiscoveredContactEntity): DiscoveredContactDTO {
  return {
    id: entity.id,
    jobId: entity.jobId,
    company: entity.company,
    domain: entity.domain,
    name: entity.name,
    designation: entity.designation,
    email: entity.email,
    sourceUrl: entity.sourceUrl,
    verificationStatus: entity.verificationStatus,
    confidenceScore: entity.confidenceScore,
    discoveredAt: entity.discoveredAt.toISOString(),
  };
}

export function extractOfficialDomain(rawDomain?: string, rawJobUrl?: string): string | null {
  const candidates = [rawDomain, rawJobUrl].filter((v): v is string => Boolean(v?.trim()));

  for (const raw of candidates) {
    const withProtocol = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    try {
      const parsed = new URL(withProtocol);
      const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (!hostname || !hostname.includes(".") || hostname === "localhost") continue;
      if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) continue;

      const isJobBoard = Array.from(JOB_BOARD_DOMAINS).some(
        (board) => hostname === board || hostname.endsWith(`.${board}`),
      );
      if (isJobBoard) continue;

      // Return apex-like domain cleanly (keep subdomains only when non-job-board)
      const clean = hostname.replace(/^(jobs|careers|apply|boards)\./, "");
      return clean || hostname;
    } catch {
      continue;
    }
  }
  return null;
}

function isIgnoredEmail(email: string): boolean {
  const lower = email.toLowerCase();
  const [local, domain] = lower.split("@");
  if (!local || !domain) return true;
  if (IGNORED_EMAIL_DOMAINS.has(domain)) return true;
  if (/\.(png|jpg|jpeg|gif|svg|webp|css|js|ico)$/i.test(lower)) return true;
  if (/^(no-?reply|donotreply|do-not-reply|mailer-daemon|postmaster|bounce)/i.test(local)) {
    return true;
  }
  return false;
}

function inferRoleFromEmail(email: string, anchorText?: string): {
  designation: string;
  confidenceBonus: number;
} {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  const text = (anchorText ?? "").trim().toLowerCase();

  if (/(recruit|talent|staffing)/.test(local) || /(recruit|talent)/.test(text)) {
    return { designation: "Recruiter / Talent Acquisition", confidenceBonus: 20 };
  }
  if (/(career|jobs|hiring|apply|opportunities)/.test(local) || /(career|jobs|hiring)/.test(text)) {
    return { designation: "Talent Acquisition", confidenceBonus: 18 };
  }
  if (/(^hr$|^hr\.|people|humanresources)/.test(local) || /\bhr\b|people team/.test(text)) {
    return { designation: "HR Team", confidenceBonus: 15 };
  }
  if (/(founder|ceo|cto|engineering|eng)/.test(local)) {
    return { designation: "Engineering / Leadership Contact", confidenceBonus: 12 };
  }
  if (/(hello|contact|info|team|support|press)/.test(local)) {
    return { designation: "General Contact", confidenceBonus: 5 };
  }
  return { designation: "Public Contact", confidenceBonus: 8 };
}

export class ContactsService {
  constructor(
    private readonly repo: DiscoveredContactRepository,
    private readonly jobsRepo: JobsRepository,
    private readonly urlFetcher: PublicUrlFetcher,
  ) {}

  async list(
    userId: string,
    filter?: { company?: string; jobId?: string },
  ): Promise<DiscoveredContactDTO[]> {
    const rows = await this.repo.listByUser(userId, filter);
    return rows.map(toDTO);
  }

  /**
   * Discovers ONLY genuinely published email contacts from legitimate public pages
   * on the company's official website. Never fabricates email addresses, never
   * enumerates mail servers, and never bypasses authentication or anti-bot gates.
   */
  async discover(
    userId: string,
    input: DiscoverContactsRequest,
  ): Promise<DiscoverContactsResponse> {
    let jobUrl = input.jobUrl;
    let company = input.company.trim();

    if (input.jobId) {
      const ownedJob = await this.jobsRepo.findById(userId, input.jobId);
      if (ownedJob) {
        company = company || ownedJob.company;
        jobUrl = jobUrl ?? ownedJob.jobUrl ?? undefined;
      }
    }

    const domain = extractOfficialDomain(input.domain, jobUrl);
    if (!domain) {
      const existing = await this.repo.listByUser(userId, {
        company,
        jobId: input.jobId,
      });
      return {
        company,
        domain: null,
        contacts: existing.map(toDTO),
        message:
          existing.length > 0
            ? "Showing previously saved public contacts for this company."
            : "Provide the company's official website domain (for example, company.com) to search publicly listed contacts.",
        sourcesChecked: [],
      };
    }

    const candidateUrls = [
      `https://${domain}/careers`,
      `https://${domain}/contact`,
      `https://${domain}/about`,
      `https://${domain}/`,
    ];

    const foundByEmail = new Map<
      string,
      {
        email: string;
        sourceUrl: string;
        designation: string;
        verificationStatus: ContactVerificationStatus;
        confidenceScore: number;
      }
    >();
    const sourcesChecked: string[] = [];

    for (const targetUrl of candidateUrls) {
      try {
        const { html, finalUrl } = await this.urlFetcher(targetUrl);
        sourcesChecked.push(finalUrl);
        const $ = cheerio.load(html);

        // 1. Explicit mailto: links carry higher discovery confidence than raw regex text
        $('a[href^="mailto:"]').each((_i, el) => {
          const href = $(el).attr("href") ?? "";
          const rawEmail = href.replace(/^mailto:/i, "").split("?")[0]?.trim().toLowerCase() ?? "";
          if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) return;
          if (isIgnoredEmail(rawEmail)) return;

          const label = $(el).text().trim();
          const role = inferRoleFromEmail(rawEmail, label);
          const sameDomain = rawEmail.endsWith(`@${domain}`) || rawEmail.endsWith(`.${domain}`);
          // Never claim VERIFIED purely because domain matches — only DISCOVERED or UNVERIFIED.
          const status: ContactVerificationStatus = sameDomain ? "DISCOVERED" : "UNVERIFIED";
          const score = Math.min(85, (sameDomain ? 55 : 35) + role.confidenceBonus);

          const prev = foundByEmail.get(rawEmail);
          if (!prev || score > prev.confidenceScore) {
            foundByEmail.set(rawEmail, {
              email: rawEmail,
              sourceUrl: finalUrl,
              designation: role.designation,
              verificationStatus: status,
              confidenceScore: score,
            });
          }
        });

        // 2. Visible text emails (strictly from the fetched HTML — never invented)
        const text = $("body").text();
        const textMatches = text.match(EMAIL_REGEX) ?? [];
        for (const match of textMatches) {
          const email = match.toLowerCase();
          if (isIgnoredEmail(email) || foundByEmail.has(email)) continue;
          const sameDomain = email.endsWith(`@${domain}`) || email.endsWith(`.${domain}`);
          if (!sameDomain) continue; // Ignore unrelated third-party emails in page body copy

          const role = inferRoleFromEmail(email);
          foundByEmail.set(email, {
            email,
            sourceUrl: finalUrl,
            designation: role.designation,
            verificationStatus: "UNVERIFIED",
            confidenceScore: Math.min(70, 40 + role.confidenceBonus),
          });
        }
      } catch {
        // Gracefully skip unreachable, 403/404, or blocked pages without bypassing protections.
        continue;
      }

      if (foundByEmail.size >= 8) break;
    }

    const toSave = Array.from(foundByEmail.values()).map((entry) => ({
      jobId: input.jobId ?? null,
      company,
      domain,
      name: null,
      designation: entry.designation,
      email: entry.email,
      sourceUrl: entry.sourceUrl,
      verificationStatus: entry.verificationStatus,
      confidenceScore: entry.confidenceScore,
    }));

    const persisted =
      toSave.length > 0 ? await this.repo.upsertMany(userId, toSave) : [];

    // Also include any previously discovered contacts for this domain/company owned by this user.
    const allForCompany =
      persisted.length > 0
        ? persisted
        : await this.repo.listByUser(userId, { company, jobId: input.jobId });

    return {
      company,
      domain,
      contacts: allForCompany.map(toDTO),
      message:
        allForCompany.length > 0
          ? `Found ${allForCompany.length} publicly listed contact(s) on ${domain}. Review before reaching out.`
          : FALLBACK_MESSAGE,
      sourcesChecked,
    };
  }
}
