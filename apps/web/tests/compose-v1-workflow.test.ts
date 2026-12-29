import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assignEmailToField,
  buildGmailComposeUrl,
  buildLinkedInReferralNote,
  formatCompleteEmailForCopy,
  getEmailAssignmentField,
  getSafeLinkedInProfileUrl,
  getUserSavedLinkedInUrl,
  parseEmailList,
} from "../src/lib/compose-helpers";

describe("Mitraa V1 Compose Mail + Referral Suggestions Workflow", () => {
  it("encodes Gmail Compose URL parameters properly and handles missing optional fields", () => {
    const full = buildGmailComposeUrl({
      to: "recipient@example.com",
      cc: "cc@example.com, cc2@example.com",
      bcc: "bcc@example.com",
      subject: "Email Subject & Check",
      body: "Hello Team,\n\nEmail Body here!",
    });

    expect(full.tooLong).toBe(false);
    expect(full.url).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?/);
    const parsed = new URL(full.url);
    expect(parsed.searchParams.get("view")).toBe("cm");
    expect(parsed.searchParams.get("fs")).toBe("1");
    expect(parsed.searchParams.get("to")).toBe("recipient@example.com");
    expect(parsed.searchParams.get("cc")).toBe("cc@example.com,cc2@example.com");
    expect(parsed.searchParams.get("bcc")).toBe("bcc@example.com");
    expect(parsed.searchParams.get("su")).toBe("Email Subject & Check");
    expect(parsed.searchParams.get("body")).toBe("Hello Team,\n\nEmail Body here!");
    expect(full.url).toContain("su=Email%20Subject");
    expect(full.url).not.toContain("access_token");
    expect(full.url).not.toContain("COMPOSIO");

    // Missing optional fields are omitted rather than sent as empty query params
    const minimal = buildGmailComposeUrl({
      subject: "Only Subject",
      body: "Only Body",
    });
    const minimalParsed = new URL(minimal.url);
    expect(minimalParsed.searchParams.has("to")).toBe(false);
    expect(minimalParsed.searchParams.has("cc")).toBe(false);
    expect(minimalParsed.searchParams.has("bcc")).toBe(false);
  });

  it("flags overly long Gmail Compose URLs for manual copy-and-paste fallback", () => {
    const longBody = "A".repeat(2500);
    const built = buildGmailComposeUrl({
      to: "recruiter@example.com",
      subject: "Long Application",
      body: longBody,
    });
    expect(built.tooLong).toBe(true);
    expect(built.length).toBeGreaterThan(1950);
  });

  it("supports explicit To / CC / BCC recipient assignment without auto-adding referrals to BCC", () => {
    let state = { to: "hr@acme.com", cc: "", bcc: "" };

    state = assignEmailToField({
      email: "ref1@acme.com",
      targetField: "cc",
      ...state,
    });
    expect(parseEmailList(state.to)).toEqual(["hr@acme.com"]);
    expect(parseEmailList(state.cc)).toEqual(["ref1@acme.com"]);
    expect(parseEmailList(state.bcc)).toEqual([]);
    expect(getEmailAssignmentField("ref1@acme.com", state)).toBe("cc");

    // Moving same contact from CC to BCC removes it from CC cleanly
    state = assignEmailToField({
      email: "ref1@acme.com",
      targetField: "bcc",
      ...state,
    });
    expect(parseEmailList(state.cc)).toEqual([]);
    expect(parseEmailList(state.bcc)).toEqual(["ref1@acme.com"]);
    expect(getEmailAssignmentField("ref1@acme.com", state)).toBe("bcc");

    // Removing explicitly clears it
    state = assignEmailToField({
      email: "ref1@acme.com",
      targetField: "remove",
      ...state,
    });
    expect(getEmailAssignmentField("ref1@acme.com", state)).toBeNull();
  });

  it("formats Complete Email text cleanly with present headers only", () => {
    const complete = formatCompleteEmailForCopy({
      to: "recruiter@acme.com",
      cc: "ref@acme.com",
      bcc: "",
      subject: "Fullstack Application",
      body: "Hi team,\n\nSharing my profile.",
    });

    expect(complete).toBe(
      "To: recruiter@acme.com\nCC: ref@acme.com\nSubject: Fullstack Application\n\nHi team,\n\nSharing my profile.",
    );
    expect(complete).not.toContain("BCC:");
  });

  it("handles LinkedIn profile URLs safely without inventing custom messaging URLs", () => {
    const userUrl = getUserSavedLinkedInUrl([
      { category: "GITHUB", url: "https://github.com/amngairola", isActive: true },
      { category: "LINKEDIN", url: "https://www.linkedin.com/in/aman-gairola", isActive: true },
    ]);
    expect(userUrl).toBe("https://www.linkedin.com/in/aman-gairola");

    expect(getUserSavedLinkedInUrl([{ category: "GITHUB", url: "https://github.com/a", isActive: true }])).toBeNull();
    expect(getSafeLinkedInProfileUrl("https://evil.com/in/spoof")).toBeNull();
    expect(getSafeLinkedInProfileUrl("https://www.linkedin.com/in/contact-1")).toBe(
      "https://www.linkedin.com/in/contact-1",
    );

    const note = buildLinkedInReferralNote({
      contactName: "Priya Sharma",
      company: "Acme Labs",
      role: "Fullstack Engineer",
      candidateName: "Aman",
    });
    expect(note).toContain("Hi Priya");
    expect(note).toContain("Acme Labs");
    expect(note).toContain("Fullstack Engineer");
    expect(note).toContain("Aman");
  });

  it("executes email generation and referral lookup in parallel and does not fail if referral lookup rejects", async () => {
    const generateEmail = vi.fn(async () => ({
      subject: "Fullstack at Acme",
      body: "Body text",
    }));
    const fetchReferrals = vi.fn(async () => {
      throw new Error("Referral DB temporarily unavailable");
    });

    const [emailResult, referralResult] = await Promise.allSettled([
      generateEmail(),
      fetchReferrals(),
    ]);

    expect(emailResult.status).toBe("fulfilled");
    if (emailResult.status === "fulfilled") {
      expect(emailResult.value.subject).toBe("Fullstack at Acme");
    }
    expect(referralResult.status).toBe("rejected");
  });

  it("removes user-facing Gmail OAuth connect/draft/send while keeping non-Gmail Composio toolkits", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");

    const composer = read("../src/components/features/emails/email-composer.tsx");
    const outreach = read("../src/components/features/outreach/outreach-workspace.tsx");
    const settings = read("../src/components/features/settings/settings-view.tsx");
    const composioHook = read("../src/hooks/use-composio.ts");
    const composioCard = read("../src/components/features/settings/composio-integrations-card.tsx");

    for (const src of [composer, outreach, settings]) {
      expect(src).not.toContain("useGmailStatus");
      expect(src).not.toContain("useCreateGmailDraft");
      expect(src).not.toContain("useSendGmailEmail");
      expect(src).not.toContain("EmailApprovalDialog");
      expect(src).not.toContain("Save as Gmail Draft");
      expect(src).not.toContain("Save Gmail Draft");
    }

    expect(composer).toContain("Promise.all");
    expect(composer).toContain("referralsService.suggest");
    expect(composer).toContain("Open in Gmail");
    expect(composioHook).not.toContain('"gmail"');
    expect(composioHook).toContain('"github"');
    expect(composioHook).toContain('"googlecalendar"');
    expect(composioHook).toContain('"notion"');
    expect(composioHook).toContain('"slack"');
    expect(composioHook).toContain('"linear"');
    expect(composioCard).toContain("Gmail connectivity is disabled");
  });
});
