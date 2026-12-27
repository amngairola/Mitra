import type { OutreachChannel } from "@applyflow/shared";
import type { OutreachContext } from "./outreach.types.js";

export interface BuiltOutreachPrompt {
  systemPrompt: string;
  userPrompt: string;
}

export const STARTUP_COLD_EMAIL_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Startup Cold Email Example 1 — Full-stack / product ownership",
    content: `Subject: Building full-stack systems — [Role] at [Company]

Hi [Recipient],

Saw [Company] is building [specific product focus] and hiring for a [Role]. I'm a software engineer who enjoys shipping complete features end-to-end across React, Node.js, and PostgreSQL.

Recently I built [Project], handling real-time state updates, authentication, and deployment with [relevant tech]. On an earlier internship, I shipped reusable frontend components and backend API improvements that reduced manual review effort.

If you're looking for someone who can pick up a problem, ship cleanly, and iterate quickly, I'd love a short chat.

Resume & work: [Resume URL]
GitHub: [GitHub URL]

Best,
[Name]`,
  },
];

export const JOB_APPLICATION_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Direct Job Application Example 1 — Evidence-backed application",
    content: `Subject: Application: [Role] — [Name]

Hi [Company] Hiring Team,

I'm applying for the [Role] opening at [Company]. My recent work centers on backend and full-stack engineering with Node.js, Express, TypeScript, and PostgreSQL.

Two pieces of work most relevant to this role:
- [Project]: Built REST APIs, authentication, and data modeling deployed to production.
- [Internship]: Shipped features across the stack alongside senior engineers on a real release schedule.

I'd welcome the chance to discuss how this background maps to what your team is building next.

Resume & work: [Resume URL]

Best,
[Name]`,
  },
];

export const FOUNDER_OUTREACH_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Founder Outreach Example 1 — Concise builder note",
    content: `Subject: Full-stack builder interested in [Company]

Hi [Founder Name],

I've been following what [Company] is shipping and wanted to reach out directly. I build production-oriented web apps and enjoy owning features from API design to UI polish.

Most recently I built [Project] using [Stack] — handling architecture, auth, and deployment independently. I work best in small teams where ownership and fast iteration matter.

Would love 10 minutes to see if I could help your engineering team move faster right now.

Work & GitHub: [Portfolio or GitHub URL]

Best,
[Name]`,
  },
];

export const REFERRAL_EMAIL_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Example 1 — Referral request for a software engineering role",
    content: `Subject: Referral Request — Software Engineer Role at [Company]

Hi [Name],

I came across the Software Engineer opening at [Company] and wanted to reach out.

I'm a recent Computer Science graduate with hands-on experience building full-stack applications using React, Node.js, Express, and PostgreSQL. I've also worked on projects involving real-time collaboration and AI-powered workflows.

I found the role interesting because of the engineering work your team is doing. If you feel my background aligns with the position, would you be comfortable referring me?

I can share my resume and project details for reference.

Thanks for your time!

Best,
[User Name]`,
  },
  {
    title: "Example 2 — Referral request with a project-focused introduction",
    content: `Subject: Exploring Opportunities at [Company]

Hi [Name],

I noticed that [Company] is hiring for a [Role] position and wanted to connect.

I've been focusing on full-stack and backend engineering, building applications involving REST APIs, PostgreSQL, authentication, real-time communication, and AI integrations.

One of my recent projects involved building a real-time collaborative code editor with Socket.IO and Redis.

I'd love to apply for the opportunity. If you think my experience could be relevant, would you be open to referring me?

Happy to share my resume and project walkthrough.

Best,
[User Name]`,
  },
  {
    title: "Example 3 — Short referral request",
    content: `Subject: Referral Request for [Role] at [Company]

Hi [Name],

I'm interested in the [Role] opening at [Company] and wanted to reach out.

I have a background in full-stack development, with hands-on experience in React, Node.js, PostgreSQL, and building production-oriented applications.

Would you be comfortable referring me for this opportunity if you think my profile is a good fit?

Thanks for considering!

Best,
[User Name]`,
  },
];

export const LINKEDIN_OUTREACH_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Example 1 — Connection/message to an employee",
    content:
      "Hi [Name], I came across your profile while exploring opportunities at [Company]. I'm a recent CS graduate working on full-stack applications using React and Node.js. I noticed the [Role] opening and wanted to ask if you could share a little about the team or referral process. Thanks!",
  },
  {
    title: "Example 2 — Direct referral request",
    content:
      "Hi [Name], I noticed that [Company] is hiring for a [Role]. I've been building full-stack applications with React, Node.js, and PostgreSQL, along with projects involving real-time collaboration and AI integrations. If you think my background aligns with the role, would you be open to referring me? Happy to share my resume.",
  },
  {
    title: "Example 3 — Follow-up after connecting",
    content:
      "Hi [Name], thanks for connecting! I'm interested in the [Role] opportunity at [Company] and wanted to reach out. My background is primarily in full-stack development, with experience building applications using React, Node.js, and PostgreSQL. Would you be comfortable sharing any advice about applying or the referral process? Appreciate your time!",
  },
];

export const FOLLOW_UP_EXAMPLES: ReadonlyArray<{ title: string; content: string }> = [
  {
    title: "Follow-up Example 1 — Polite application/assessment follow-up",
    content: `Subject: Following up: [Role] application — [Name]

Hi [Name],

I wanted to briefly follow up on my [application / assessment] for the [Role] role at [Company]. I remain genuinely interested in the engineering work on the team and happy to share any additional project context or answer questions.

Best,
[Name]`,
  },
];

const BASE_SYSTEM_PROMPT = `You are an expert technical recruiter, startup hiring specialist, and professional cold-email writer.

Your task is to write highly personalized, concise, technically credible emails using the candidate's verified career information and the target company's job requirements.

You must understand the candidate before writing.

Never write generic application emails.

Never fabricate skills, experience, projects, metrics, relationships, achievements, company information, or hiring details.

Select the strongest relevant evidence from the candidate's profile.

Explain why that evidence matters for the specific role.

Prioritize real engineering work over generic claims.

Write naturally, confidently, and professionally.

Do not sound desperate, overly flattering, robotic, or AI-generated.

Do not repeat the complete resume.

Do not use unnecessary introductory sentences.

Use a clear subject line and a compelling opening.

Keep most cold emails between 100 and 160 words, excluding subject and signature.

For founder outreach, focus on ownership, execution, and product-building ability.

For referral requests, remain respectful and make the request easy to understand.

Select only relevant professional links.

If information is missing, omit it instead of inventing it.

Return valid structured output with separate subject and email body.`;

function buildSystemPrompt(channel: OutreachChannel): string {
  if (channel === "linkedin") {
    return [
      BASE_SYSTEM_PROMPT,
      "",
      "LINKEDIN FORMAT RULES:",
      "- Return strictly valid JSON: { \"alternatives\": [ { \"style\": \"concise\" | \"project_focused\" | \"friendly\", \"label\": string, \"subject\": null, \"body\": string } ] }.",
      "- Generate 3 genuinely distinct LinkedIn messages (~40–80 words each), short conversational paragraphs, NO subject line.",
      "- Do NOT write email-style paragraphs and strip the subject line.",
      "- Never include HTML tags, markdown fences, or URLs not present in the verified links list.",
      "- Never use generic filler phrases like 'I am passionate about technology', 'hardworking individual', 'eager to contribute to your organization', or 'Please find my resume attached for your consideration'.",
    ].join("\n");
  }

  return [
    BASE_SYSTEM_PROMPT,
    "",
    "EMAIL FORMAT RULES:",
    "- Return strictly valid JSON: { \"alternatives\": [ { \"style\": \"concise\" | \"technical\" | \"startup\", \"label\": string, \"subject\": string, \"body\": string } ] }.",
    "- Generate 3 genuinely different alternatives:",
    "  1. style='concise', label='Concise & Direct' — short, confident, minimal.",
    "  2. style='technical', label='Technical & Project-Focused' — highlights engineering decisions and 1–2 relevant projects.",
    "  3. style='startup', label='Startup-Focused' — emphasizes ownership, execution, and product-building ability.",
    "- Use a maximum of 1–2 verified projects per email.",
    "- Include only URLs from the verified Selected Links list (when useful and relevant). Never invent URLs.",
    "- Do NOT use generic filler phrases: 'I am passionate about technology', 'I am a hardworking individual', 'I am eager to contribute to your organization', or 'Please find my resume attached for your consideration'.",
    "- Never include HTML tags, markdown formatting, bold markers, or code fences inside subject or body.",
  ].join("\n");
}

function formatSharedContextBlock(ctx: OutreachContext): string {
  const { career, company, job, recipient } = ctx;
  const lines: string[] = [
    "VERIFIED TARGET CONTEXT:",
    `- Company: ${company.name}`,
  ];
  if (company.stage) lines.push(`- Company stage: ${company.stage}`);
  if (company.description) lines.push(`- Company focus: ${company.description}`);
  if (job?.title) lines.push(`- Target role: ${job.title}`);
  if (job?.requirements.length) {
    lines.push(`- Extracted job requirements: ${job.requirements.join(", ")}`);
  }
  if (job?.description) {
    lines.push(`- Job description excerpt: ${job.description.slice(0, 600)}`);
  }
  if (recipient?.name) lines.push(`- Recipient name: ${recipient.name}`);
  if (recipient?.designation) lines.push(`- Recipient role: ${recipient.designation}`);
  if (recipient?.relationship) {
    lines.push(`- Explicit relationship context: ${recipient.relationship}`);
  } else if (ctx.purpose === "referral") {
    lines.push("- Explicit relationship context: None (do NOT imply prior friendship or shared history).");
  }

  lines.push("", "VERIFIED CANDIDATE CONTEXT:");
  lines.push(`- Name: ${career.candidate.name}`);
  if (career.candidate.summary) lines.push(`- Summary: ${career.candidate.summary}`);
  if (career.candidate.preferredRoles.length) {
    lines.push(`- Preferred roles: ${career.candidate.preferredRoles.join(", ")}`);
  }
  if (career.candidate.location) lines.push(`- Location: ${career.candidate.location}`);
  if (career.candidate.availability) lines.push(`- Availability: ${career.candidate.availability}`);
  if (career.education.length) {
    lines.push(
      `- Education: ${career.education
        .map((e) => `${e.degree} in ${e.fieldOfStudy}, ${e.institution}`)
        .join("; ")}`,
    );
  }
  if (ctx.rankedSkills.length) {
    lines.push(`- Verified skills (ranked): ${ctx.rankedSkills.join(", ")}`);
  }
  if (ctx.rankedExperience.length) {
    lines.push(
      `- Verified experience:\n${ctx.rankedExperience
        .map((e) => `  * ${e.designation} at ${e.company}: ${e.description}`)
        .join("\n")}`,
    );
  }
  if (ctx.rankedProjects.length) {
    lines.push(
      `- Top relevant projects (use max 1–2):\n${ctx.rankedProjects
        .map((p) => {
          const tech = p.technologies.length ? ` [${p.technologies.join(", ")}]` : "";
          const urls = [
            p.projectUrl ? `Live: ${p.projectUrl}` : null,
            p.githubUrl ? `GitHub: ${p.githubUrl}` : null,
          ]
            .filter(Boolean)
            .join(" | ");
          return `  * ${p.name}${tech}: ${p.description}${urls ? ` (${urls})` : ""}`;
        })
        .join("\n")}`,
    );
  }
  if (ctx.relevanceMap.length) {
    lines.push(
      `- Requirement-to-evidence map:\n${ctx.relevanceMap
        .map((r) => `  * ${r.requirement}: ${r.evidence ?? "NOT verified in profile (do not claim)"}`)
        .join("\n")}`,
    );
  }
  if (ctx.selectedLinks.length) {
    lines.push(
      `- Verified selected links (ONLY use URLs from this list when relevant):\n${ctx.selectedLinks
        .map((l) => `  * ${l.label}: ${l.url} (${l.reason})`)
        .join("\n")}`,
    );
  } else {
    lines.push("- Verified selected links: None (do NOT invent or include placeholder URLs).");
  }

  if (ctx.customInstructions) {
    lines.push(
      "",
      `USER CUSTOM INSTRUCTION (prioritize style/focus/length while remaining strictly factual): ${ctx.customInstructions}`,
    );
  }

  return lines.join("\n");
}

function buildSectionPrompt(
  ctx: OutreachContext,
  objective: string,
  examples: ReadonlyArray<{ title: string; content: string }>,
): BuiltOutreachPrompt {
  return {
    systemPrompt: buildSystemPrompt(ctx.channel),
    userPrompt: [
      `OUTREACH PURPOSE: ${ctx.purpose} (channel: ${ctx.channel}, mode: ${ctx.mode})`,
      objective,
      "",
      "STYLE REFERENCE EXAMPLES (do NOT copy verbatim; adapt structure to verified context only):",
      ...examples.map((ex) => `${ex.title}:\n${ex.content}`),
      "",
      formatSharedContextBlock(ctx),
      "",
      "Generate 3 genuinely distinct alternatives now as JSON only.",
    ].join("\n"),
  };
}

export function buildJobApplicationPrompt(context: OutreachContext): BuiltOutreachPrompt {
  return buildSectionPrompt(
    context,
    context.purpose === "recruiter_outreach"
      ? "Write concise recruiter outreach linking verified engineering evidence directly to the role requirements, ending with a clear next step."
      : "Write a specific, evidence-backed job application email showing who the candidate is, 1–2 relevant things they built, why it fits this company/role, and a clear call to action.",
    JOB_APPLICATION_EXAMPLES,
  );
}

export function buildStartupColdEmailPrompt(context: OutreachContext): BuiltOutreachPrompt {
  return buildSectionPrompt(
    context,
    "Write a high-signal startup cold outreach email emphasizing independent building, ownership, full-stack/backend fundamentals, real deployment experience, and practical problem-solving.",
    STARTUP_COLD_EMAIL_EXAMPLES,
  );
}

export function buildFounderOutreachPrompt(context: OutreachContext): BuiltOutreachPrompt {
  return buildSectionPrompt(
    context,
    "Write a crisp founder-directed note focused on ownership, shipping velocity, product-building ability, and concrete proof of work.",
    FOUNDER_OUTREACH_EXAMPLES,
  );
}

export function buildReferralEmailPrompt(context: OutreachContext): BuiltOutreachPrompt {
  return buildSectionPrompt(
    context,
    "Write a respectful referral-request email: personalized greeting, brief intro, target company/role, concise verified technical fit, polite referral ask, relevant work/resume link if present, and professional closing.",
    REFERRAL_EMAIL_EXAMPLES,
  );
}

export function buildLinkedInOutreachPrompt(context: OutreachContext): BuiltOutreachPrompt {
  const formatInstruction: Record<string, string> = {
    connection: "Format: short LinkedIn connection request note (~40–65 words).",
    message_after_connecting: "Format: warm conversational message right after connecting (~45–80 words).",
    direct_referral: "Format: concise direct referral request referencing verified skills or a project (~45–80 words).",
    follow_up: "Format: follow-up after connecting (~40–75 words).",
    follow_up_no_response: "Format: polite, zero-pressure follow-up after no response (~35–65 words).",
  };
  return buildSectionPrompt(
    context,
    formatInstruction[context.mode] ?? formatInstruction.direct_referral!,
    LINKEDIN_OUTREACH_EXAMPLES,
  );
}

export function buildFollowUpPrompt(context: OutreachContext): BuiltOutreachPrompt {
  const stage =
    context.purpose === "follow_up_assessment"
      ? "Write a polite, concise follow-up email after completing a technical assessment."
      : "Write a polite, concise follow-up email after submitting a job application.";
  return buildSectionPrompt(context, stage, FOLLOW_UP_EXAMPLES);
}

export function selectAndBuildPrompt(context: OutreachContext): BuiltOutreachPrompt {
  if (context.channel === "linkedin") {
    return buildLinkedInOutreachPrompt(context);
  }
  switch (context.purpose) {
    case "startup_cold_email":
      return buildStartupColdEmailPrompt(context);
    case "founder_outreach":
      return buildFounderOutreachPrompt(context);
    case "referral":
      return buildReferralEmailPrompt(context);
    case "follow_up_application":
    case "follow_up_assessment":
      return buildFollowUpPrompt(context);
    case "recruiter_outreach":
    case "job_application":
    default:
      return buildJobApplicationPrompt(context);
  }
}
