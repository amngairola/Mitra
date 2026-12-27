import type { OutreachChannel, OutreachMode } from "@applyflow/shared";

export interface OutreachPromptContext {
  channel: OutreachChannel;
  mode: OutreachMode;
  candidateName: string;
  education: string[];
  summary: string;
  relevantSkills: string[];
  relevantExperience: Array<{
    company: string;
    designation: string;
    summary: string;
  }>;
  relevantProjects: Array<{
    name: string;
    description: string;
    technologies: string[];
    githubUrl: string | null;
    projectUrl: string | null;
  }>;
  portfolioLinks: string[];
  targetCompany: string;
  targetRole: string | null;
  jobDescriptionExcerpt: string | null;
  contactName: string;
  contactDesignation: string | null;
  contactNotes: string | null;
  customInstruction: string | null;
}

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

const MODE_GUIDANCE: Record<OutreachMode, string> = {
  standard: "Write a balanced, polished referral request email with clear context and a polite ask.",
  short: "Keep the email especially brief and direct while staying warm and specific.",
  project_focused:
    "Lead with the candidate's most relevant saved project or engineering work connected to the target role.",
  connection:
    "Write a light LinkedIn connection note or initial message asking briefly about the team or referral process.",
  direct_referral:
    "Write a concise LinkedIn direct referral request referencing verified skills or projects and offering to share the resume.",
  follow_up:
    "Write a warm LinkedIn follow-up message after connecting, transitioning smoothly into the role and referral ask.",
};

export function buildOutreachSystemPrompt(channel: OutreachChannel): string {
  const formatRules =
    channel === "email"
      ? [
          "Return strictly valid JSON with shape: { \"alternatives\": [ { \"style\": \"concise\" | \"project_focused\" | \"friendly\", \"label\": string, \"subject\": string, \"body\": string } ] }.",
          "Include exactly 3 distinct alternatives: one concise & direct, one project/experience focused, and one friendly & conversational.",
          "Each email must include a clear non-empty subject line and body of approximately 100–160 words.",
          "Include greeting, brief intro, reason for reaching out, relevant background, polite referral ask, and closing.",
        ]
      : [
          "Return strictly valid JSON with shape: { \"alternatives\": [ { \"style\": \"concise\" | \"project_focused\" | \"friendly\", \"label\": string, \"subject\": null, \"body\": string } ] }.",
          "Include exactly 3 distinct alternatives: one concise & direct, one project/experience focused, and one friendly & conversational.",
          "LinkedIn messages MUST be conversational, short paragraphs, NO subject line (subject must be null), and approximately 40–80 words.",
          "Do NOT write an email and strip its subject line.",
        ];

  return [
    "You are an expert career writing assistant helping a job seeker write natural, human-sounding referral outreach.",
    "STRICT FACTUALITY RULES:",
    "- Use ONLY the verified candidate, role, company, and contact facts provided in the prompt.",
    "- NEVER invent experience, degrees, metrics, projects, job titles, companies, or prior relationships.",
    "- If a role, skill, project, or link is missing, omit it naturally or use a neutral phrase like 'an open role'.",
    "- Avoid excessive flattery, desperate wording, corporate fluff, repeating a full resume, or sounding like a template.",
    "- Do NOT include markdown formatting, bullet dumps, code fences, HTML tags, or internal notes inside subject or body.",
    ...formatRules,
  ].join("\n");
}

export function buildOutreachUserPrompt(ctx: OutreachPromptContext): string {
  const examples =
    ctx.channel === "email" ? REFERRAL_EMAIL_EXAMPLES : LINKEDIN_OUTREACH_EXAMPLES;

  const lines: string[] = [
    `Channel: ${ctx.channel}`,
    `Mode: ${ctx.mode} — ${MODE_GUIDANCE[ctx.mode]}`,
    "",
    "Style references (DO NOT copy verbatim or invent facts from these examples):",
    ...examples.map((ex) => `${ex.title}:\n${ex.content}`),
    "",
    "Verified context:",
    `- Candidate name: ${ctx.candidateName || "Not provided"}`,
    `- Target company: ${ctx.targetCompany}`,
    `- Target role: ${ctx.targetRole || "Not specified"}`,
    `- Referral contact name: ${ctx.contactName}`,
  ];

  if (ctx.contactDesignation) lines.push(`- Contact role: ${ctx.contactDesignation}`);
  if (ctx.contactNotes) lines.push(`- Relationship / notes: ${ctx.contactNotes}`);
  if (ctx.summary) lines.push(`- Candidate summary: ${ctx.summary}`);
  if (ctx.education.length > 0) lines.push(`- Education: ${ctx.education.join("; ")}`);
  if (ctx.relevantSkills.length > 0) {
    lines.push(`- Relevant skills: ${ctx.relevantSkills.join(", ")}`);
  }
  if (ctx.relevantExperience.length > 0) {
    lines.push(
      `- Relevant experience:\n${ctx.relevantExperience
        .map((exp) => `  * ${exp.designation} at ${exp.company}: ${exp.summary}`)
        .join("\n")}`,
    );
  }
  if (ctx.relevantProjects.length > 0) {
    lines.push(
      `- Relevant projects:\n${ctx.relevantProjects
        .map((proj) => {
          const tech = proj.technologies.length ? ` [${proj.technologies.join(", ")}]` : "";
          const links = [
            proj.projectUrl ? `Demo: ${proj.projectUrl}` : null,
            proj.githubUrl ? `GitHub: ${proj.githubUrl}` : null,
          ]
            .filter(Boolean)
            .join(" | ");
          return `  * ${proj.name}${tech}: ${proj.description}${links ? ` (${links})` : ""}`;
        })
        .join("\n")}`,
    );
  }
  if (ctx.portfolioLinks.length > 0) {
    lines.push(`- Walkthrough / portfolio links: ${ctx.portfolioLinks.join(", ")}`);
  }
  if (ctx.jobDescriptionExcerpt) {
    lines.push(`- Job description excerpt: ${ctx.jobDescriptionExcerpt}`);
  }
  if (ctx.customInstruction) {
    lines.push(
      "",
      `User custom instruction (prioritize style/length/focus while staying 100% factual): ${ctx.customInstruction}`,
    );
  }

  lines.push(
    "",
    "Generate 3 meaningfully distinct alternatives now as JSON only (concise, project_focused, friendly).",
  );

  return lines.join("\n");
}
