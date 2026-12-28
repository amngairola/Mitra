import fs from "node:fs";
import path from "node:path";
import type { JobDTO } from "@applyflow/shared";
import { describe, expect, it } from "vitest";
import {
  deriveJobComposerPatch,
  shouldShowEmailEditor,
  type EmailComposerState,
} from "../src/lib/composer-state";

function makeJob(overrides: Partial<JobDTO> = {}): JobDTO {
  return {
    id: "job-1",
    userId: "user-1",
    company: "LnP Infotech Pvt. Ltd.",
    role: "Fullstack",
    description: "Build full-stack web apps with React, Node.js, and PostgreSQL.",
    location: "Pune",
    employmentType: "Full-time",
    experienceLevel: "Mid Level",
    salaryRange: null,
    jobUrl: "https://example.com/jobs/fullstack",
    sourceType: "TEXT",
    status: "SAVED",
    extractedDetails: {
      workMode: "Hybrid",
      minExperienceYears: 2,
      maxExperienceYears: 4,
      requiredSkills: ["React", "Node.js", "PostgreSQL"],
      preferredSkills: [],
      responsibilities: [],
      qualifications: [],
      educationRequirements: [],
      applicationUrl: "https://example.com/jobs/fullstack",
      applicationDeadline: "",
      recruiterContact: {
        name: "Priya Sharma",
        email: "priya@lnpinfotech.example",
        phone: "",
        linkedinUrl: "",
      },
      additionalNotes: [],
    },
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

describe("Email Composer State Machine & Auto-Population", () => {
  it("hides the email editor in initial, generating, and error states without a draft", () => {
    const hiddenStates: EmailComposerState[] = ["initial", "generating", "error"];
    for (const state of hiddenStates) {
      expect(
        shouldShowEmailEditor({
          state,
          hasGeneratedDraft: false,
          hasRestoredDraft: false,
        }),
      ).toBe(false);
    }
  });

  it("shows the email editor after generation, during editing/sending/sent, or when a draft exists", () => {
    const visibleStates: EmailComposerState[] = ["generated", "editing", "sending", "sent"];
    for (const state of visibleStates) {
      expect(
        shouldShowEmailEditor({
          state,
          hasGeneratedDraft: false,
          hasRestoredDraft: false,
        }),
      ).toBe(true);
    }

    expect(
      shouldShowEmailEditor({
        state: "error",
        hasGeneratedDraft: true,
        hasRestoredDraft: false,
      }),
    ).toBe(true);
    expect(
      shouldShowEmailEditor({
        state: "error",
        hasGeneratedDraft: false,
        hasRestoredDraft: true,
      }),
    ).toBe(true);
  });

  it("populates company, role, and recruiter contact from a saved job when not manually edited", () => {
    const job = makeJob();
    const patch = deriveJobComposerPatch({
      job,
      manualRecipientEmail: false,
      manualRecipientName: false,
      currentRecipientEmail: "",
      currentRecipientName: "",
    });
    expect(patch).toEqual({
      company: "LnP Infotech Pvt. Ltd.",
      role: "Fullstack",
      recipientEmail: "priya@lnpinfotech.example",
      recipientName: "Priya Sharma",
    });
  });

  it("preserves manually entered recipient details when switching jobs", () => {
    const secondJob = makeJob({
      id: "job-2",
      company: "Acme Labs",
      role: "Backend Engineer",
      extractedDetails: {
        workMode: "Remote",
        minExperienceYears: null,
        maxExperienceYears: null,
        requiredSkills: ["Node.js"],
        preferredSkills: [],
        responsibilities: [],
        qualifications: [],
        educationRequirements: [],
        applicationUrl: "",
        applicationDeadline: "",
        recruiterContact: {
          name: "Other Recruiter",
          email: "other@acme.example",
          phone: "",
          linkedinUrl: "",
        },
        additionalNotes: [],
      },
    });

    const patch = deriveJobComposerPatch({
      job: secondJob,
      manualRecipientEmail: true,
      manualRecipientName: true,
      currentRecipientEmail: "manual@founder.example",
      currentRecipientName: "Manual Founder",
    });

    expect(patch).toEqual({
      company: "Acme Labs",
      role: "Backend Engineer",
      recipientEmail: "manual@founder.example",
      recipientName: "Manual Founder",
    });
  });

  it("does not invent recipient values when recruiter contact is missing", () => {
    const job = makeJob({
      extractedDetails: {
        workMode: "",
        minExperienceYears: null,
        maxExperienceYears: null,
        requiredSkills: [],
        preferredSkills: [],
        responsibilities: [],
        qualifications: [],
        educationRequirements: [],
        applicationUrl: "",
        applicationDeadline: "",
        recruiterContact: null,
        additionalNotes: [],
      },
    });
    const patch = deriveJobComposerPatch({
      job,
      manualRecipientEmail: false,
      manualRecipientName: false,
      currentRecipientEmail: "",
      currentRecipientName: "",
    });
    expect(patch.recipientEmail).toBe("");
    expect(patch.recipientName).toBe("");
  });

  it("wires editor gating, fetch-by-ID, manual edit confirmation, and Gmail approval in components", () => {
    const composer = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/emails/email-composer.tsx"),
      "utf8",
    );
    expect(composer).toContain("useJob(selectedJobId)");
    expect(composer).toContain("shouldShowEmailEditor({");
    expect(composer).toContain("{showEditor && (");
    expect(composer).toContain("Keep editing");
    expect(composer).toContain("Replace edits");
    expect(composer).toContain("EmailApprovalDialog");
    expect(composer).toContain("Auto-populated from saved job:");
    expect(composer).toContain("Generate Templates");
    expect(composer).toContain("Reconnect Gmail");
    expect(composer).toContain("Retry Save Draft");
    expect(composer).toContain("error.requestId");
    expect(composer).not.toContain("HF_TOKEN");
    expect(composer).not.toContain("NEXT_PUBLIC_HF_");

    const settingsView = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/settings/settings-view.tsx"),
      "utf8",
    );
    expect(settingsView).toContain("gmailNeedsReconnect");
    expect(settingsView).toContain("Reconnect required");
    expect(settingsView).toContain("Reconnect Gmail");

    const outreachWorkspace = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/outreach/outreach-workspace.tsx"),
      "utf8",
    );
    expect(outreachWorkspace).toContain("isGmailNeedsReconnect");
    expect(outreachWorkspace).toContain("Gmail reconnection required");
    expect(outreachWorkspace).toContain("Reconnect Gmail");
    expect(outreachWorkspace).toContain("Retry Save Draft");
    expect(outreachWorkspace).toContain("error.requestId");
    expect(outreachWorkspace).toContain("GMAIL_MISSING_SCOPE");

    const apiClientSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/api-client.ts"),
      "utf8",
    );
    expect(apiClientSource).toContain("requestId");

    const addJobDialog = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/jobs/add-job-dialog.tsx"),
      "utf8",
    );
    expect(addJobDialog).toContain("appendMissingMetadata");
    expect(addJobDialog).toContain("setSaveError(msg)");
    expect(addJobDialog).toContain("Confirm & Save Job");
    expect(addJobDialog).toContain("Nothing is persisted until you confirm.");

    const jobDetailView = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/jobs/job-detail-view.tsx"),
      "utf8",
    );
    expect(jobDetailView).toContain("/emails?jobId=");
    expect(jobDetailView).toContain("Create Email");

    const jobCard = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/jobs/job-card.tsx"),
      "utf8",
    );
    expect(jobCard).toContain("Create Email");
  });
});
