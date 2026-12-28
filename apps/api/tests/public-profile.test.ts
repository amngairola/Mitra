import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { TokenConfig } from "../src/utils/authCrypto.js";
import { createInMemoryStores } from "./inMemoryRepositories.js";

const TOKEN_CONFIG: TokenConfig = {
  accessSecret: "public-profile-test-access-secret-32chars",
  refreshSecret: "public-profile-test-refresh-secret-32chars",
  accessExpiresIn: "15m",
  refreshExpiresIn: "7d",
};

describe("Public Career Profile & Portfolio API", () => {
  let stores: ReturnType<typeof createInMemoryStores>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    stores = createInMemoryStores();
    app = createApp({
      authRepository: stores.authRepository,
      profileRepository: stores.profileRepository,
      publicProfileRepository: stores.publicProfileRepository,
      jobsRepository: stores.jobsRepository,
      referralsRepository: stores.referralsRepository,
      gmailRepository: stores.gmailRepository,
      tokenConfig: TOKEN_CONFIG,
    });
  });

  async function registerUser(name: string, email: string) {
    const res = await request(app).post("/api/auth/register").send({
      name,
      email,
      password: "StrongPassword123",
    });
    expect(res.status).toBe(201);
    return {
      userId: res.body.user.id as string,
      auth: { Authorization: `Bearer ${res.body.accessToken as string}` },
    };
  }

  it("requires auth on owner endpoints and returns 404 for unpublished or unknown slugs", async () => {
    expect((await request(app).get("/api/public-profile/me")).status).toBe(401);
    expect((await request(app).put("/api/public-profile/me").send({ slug: "alice" })).status).toBe(
      401,
    );
    expect((await request(app).get("/api/public-profile/preview")).status).toBe(401);
    expect((await request(app).post("/api/public-profile/publish")).status).toBe(401);
    expect((await request(app).post("/api/public-profile/unpublish")).status).toBe(401);

    // Publish before saving settings -> 400
    const alice = await registerUser("Alice Dev", "alice-private@example.com");
    const pubBeforeSave = await request(app).post("/api/public-profile/publish").set(alice.auth);
    expect(pubBeforeSave.status).toBe(400);

    // Unknown slug -> 404
    expect((await request(app).get("/api/public-profile/does-not-exist")).status).toBe(404);

    // Save draft (unpublished by default) -> still 404 publicly
    const saved = await request(app).put("/api/public-profile/me").set(alice.auth).send({
      slug: "alice-dev",
      headline: "Backend Engineer",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.isPublished).toBe(false);
    expect((await request(app).get("/api/public-profile/alice-dev")).status).toBe(404);
  });

  it("strictly enforces opt-in privacy defaults and strips private IDs, account email, resume text, jobs, referrals, and Gmail data", async () => {
    const alice = await registerUser("Alice Dev", "alice-secret@example.com");

    await request(app).put("/api/profile").set(alice.auth).send({
      summary: "Private summary text",
      location: "Bengaluru",
      availability: "Immediate",
    });
    await request(app).post("/api/profile/skills").set(alice.auth).send({ name: "TypeScript" });
    await request(app).post("/api/profile/projects").set(alice.auth).send({
      name: "Secret Project",
      description: "Internal details",
      technologies: ["Node.js"],
      githubUrl: "https://github.com/alice/secret",
      projectUrl: "https://secret.example.com",
    });
    await request(app).post("/api/profile/links").set(alice.auth).send({
      label: "Private Resume PDF",
      url: "https://resume.example.com/alice.pdf",
      category: "RESUME",
      isActive: true,
    });
    await request(app).post("/api/jobs").set(alice.auth).send({
      company: "Confidential Corp",
      role: "Staff Engineer",
      description: "Top secret job",
      sourceType: "MANUAL",
    });
    await request(app).post("/api/referrals").set(alice.auth).send({
      name: "Private Contact",
      company: "Confidential Corp",
      email: "insider@confidential.example.com",
      sourceType: "MANUAL",
    });
    await stores.profileRepository.saveResume(alice.userId, {
      fileUrl: "/uploads/resumes/alice-secret.pdf",
      extractedText: "SSN 000-00-0000 CONFIDENTIAL RESUME TEXT",
    });
    await stores.gmailRepository.upsert(alice.userId, {
      gmailEmail: "alice-gmail@gmail.com",
      accessTokenEncrypted: "enc-access",
      refreshTokenEncrypted: "enc-refresh",
      scope: "https://www.googleapis.com/auth/gmail.compose",
      tokenExpiresAt: null,
    });

    // Save with default opt-in settings (only name + headline enabled) and publish
    await request(app).put("/api/public-profile/me").set(alice.auth).send({
      slug: "alice-opt-in",
      headline: "Software Engineer",
      showContactEmail: true, // contactEmail itself is empty AND visibleSections.contactEmail is false
    });
    await request(app).post("/api/public-profile/publish").set(alice.auth);

    const res = await request(app).get("/api/public-profile/alice-opt-in");
    expect(res.status).toBe(200);
    const portfolio = res.body.portfolio;
    expect(portfolio.name).toBe("Alice Dev");
    expect(portfolio.headline).toBe("Software Engineer");
    expect(portfolio.about).toBeNull();
    expect(portfolio.location).toBeNull();
    expect(portfolio.availability).toBeNull();
    expect(portfolio.contactEmail).toBeNull();
    expect(portfolio.skills).toEqual([]);
    expect(portfolio.projects).toEqual([]);
    expect(portfolio.experience).toEqual([]);
    expect(portfolio.education).toEqual([]);
    expect(portfolio.links).toEqual([]);
    expect(portfolio.resumeLink).toBeNull();
    expect(portfolio.videos).toEqual([]);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(alice.userId);
    expect(serialized).not.toContain("alice-secret@example.com");
    expect(serialized).not.toContain("CONFIDENTIAL RESUME TEXT");
    expect(serialized).not.toContain("alice-secret.pdf");
    expect(serialized).not.toContain("Confidential Corp");
    expect(serialized).not.toContain("Private Contact");
    expect(serialized).not.toContain("alice-gmail@gmail.com");
    expect(serialized).not.toContain("enc-access");
    expect(serialized).not.toContain('"id":');
    expect(serialized).not.toContain('"userId":');
  });

  it("filters hidden projects, orders featured projects, gates projectLinks/resumeLink/links/contactEmail, and excludes foreign IDs", async () => {
    const alice = await registerUser("Alice Builder", "alice-login@example.com");
    const bob = await registerUser("Bob Builder", "bob-login@example.com");

    const p1 = (
      await request(app).post("/api/profile/projects").set(alice.auth).send({
        name: "Alpha",
        description: "First project",
        technologies: ["React"],
        githubUrl: "https://github.com/alice/alpha",
        projectUrl: "https://alpha.example.com",
      })
    ).body.project.id as string;
    const p2 = (
      await request(app).post("/api/profile/projects").set(alice.auth).send({
        name: "Beta",
        description: "Second project",
        technologies: ["Node.js"],
        githubUrl: "https://github.com/alice/beta",
        projectUrl: "https://beta.example.com",
      })
    ).body.project.id as string;
    const p3 = (
      await request(app).post("/api/profile/projects").set(alice.auth).send({
        name: "Gamma Hidden",
        description: "Should never appear",
        technologies: ["Go"],
      })
    ).body.project.id as string;
    const bobProject = (
      await request(app).post("/api/profile/projects").set(bob.auth).send({
        name: "Bob Secret Project",
        description: "Not Alice's",
        technologies: ["Rust"],
      })
    ).body.project.id as string;

    const ghLink = (
      await request(app).post("/api/profile/links").set(alice.auth).send({
        label: "GitHub",
        url: "https://github.com/alice",
        category: "GITHUB",
        isActive: true,
      })
    ).body.link.id as string;
    await request(app).post("/api/profile/links").set(alice.auth).send({
      label: "Private Link",
      url: "https://private.example.com",
      category: "CUSTOM",
      isActive: true,
    });
    const resumeLink = (
      await request(app).post("/api/profile/links").set(alice.auth).send({
        label: "Resume",
        url: "https://resume.example.com/alice",
        category: "RESUME",
        isActive: true,
      })
    ).body.link.id as string;
    const bobLink = (
      await request(app).post("/api/profile/links").set(bob.auth).send({
        label: "Bob Link",
        url: "https://bob.example.com",
        category: "WEBSITE",
        isActive: true,
      })
    ).body.link.id as string;

    await request(app).post("/api/profile/media").set(alice.auth).send({
      type: "INTRO_VIDEO",
      title: "Intro Loom",
      mediaUrl: "https://www.loom.com/share/1234567890abcdef12345678",
    });

    await request(app)
      .put("/api/public-profile/me")
      .set(alice.auth)
      .send({
        slug: "alice-builder",
        headline: "Full Stack Engineer",
        contactEmail: "hello@alice.dev",
        showContactEmail: true,
        allowIndexing: false,
        featuredProjectIds: [p2, bobProject], // Bob's ID must be dropped
        hiddenProjectIds: [p3],
        visibleLinkIds: [ghLink, resumeLink, bobLink], // Bob's link & Private Link excluded
        visibleSections: {
          profileImage: false,
          name: true,
          headline: true,
          about: true,
          location: false,
          skills: true,
          education: false,
          experience: false,
          projects: true,
          projectLinks: false, // Links must be stripped from projects
          professionalLinks: true,
          resumeLink: true,
          introVideo: true,
          walkthroughVideos: false,
          contactEmail: true,
        },
      });
    await request(app).post("/api/public-profile/publish").set(alice.auth);

    const res = await request(app).get("/api/public-profile/alice-builder");
    expect(res.status).toBe(200);
    const p = res.body.portfolio;
    expect(p.allowIndexing).toBe(false);
    expect(p.contactEmail).toBe("hello@alice.dev");
    expect(p.contactEmail).not.toBe("alice-login@example.com");
    expect(p.projects.map((x: { name: string }) => x.name)).toEqual(["Beta", "Alpha"]);
    expect(p.projects[0].featured).toBe(true);
    expect(p.projects[1].featured).toBe(false);
    expect(p.projects[0].githubUrl).toBeNull();
    expect(p.projects[0].projectUrl).toBeNull();
    expect(p.links.map((l: { label: string }) => l.label)).toEqual(["GitHub"]);
    expect(p.resumeLink?.label).toBe("Resume");
    expect(p.videos).toHaveLength(1);
    expect(p.videos[0].title).toBe("Intro Loom");

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("Gamma Hidden");
    expect(serialized).not.toContain("Bob Secret Project");
    expect(serialized).not.toContain("Bob Link");
    expect(serialized).not.toContain("private.example.com");
    expect(serialized).not.toContain("alice-login@example.com");

    // Owner preview reports hidden sections cleanly and reuses the same portfolio shape
    const preview = await request(app).get("/api/public-profile/preview").set(alice.auth);
    expect(preview.status).toBe(200);
    expect(preview.body.isPublished).toBe(true);
    expect(preview.body.hiddenSections).toContain("Education");
    expect(preview.body.hiddenSections).toContain("Experience");
    expect(preview.body.portfolio.projects.map((x: { name: string }) => x.name)).toEqual([
      "Beta",
      "Alpha",
    ]);
  });

  it("handles duplicate/reserved/invalid slugs, cross-user isolation, slug changes with old-slug redirects, and unpublish", async () => {
    const alice = await registerUser("Alice One", "alice1@example.com");
    const bob = await registerUser("Bob Two", "bob2@example.com");

    // Reserved & invalid slugs
    expect((await request(app).get("/api/public-profile/check-slug/admin")).body.available).toBe(
      false,
    );
    expect((await request(app).get("/api/public-profile/check-slug/ab")).body.available).toBe(false);
    expect(
      (await request(app).get("/api/public-profile/check-slug/bad--slug")).body.available,
    ).toBe(false);
    expect(
      (await request(app).put("/api/public-profile/me").set(alice.auth).send({ slug: "settings" }))
        .status,
    ).toBe(400);

    // Alice takes "alice-one" and publishes
    await request(app)
      .put("/api/public-profile/me")
      .set(alice.auth)
      .send({ slug: "alice-one", headline: "Engineer" });
    await request(app).post("/api/public-profile/publish").set(alice.auth);

    // Alice checking her own slug sees available: true; Bob sees available: false and 409 on PUT
    expect(
      (await request(app).get("/api/public-profile/check-slug/alice-one").set(alice.auth)).body
        .available,
    ).toBe(true);
    expect(
      (await request(app).get("/api/public-profile/check-slug/alice-one").set(bob.auth)).body
        .available,
    ).toBe(false);
    expect(
      (await request(app).put("/api/public-profile/me").set(bob.auth).send({ slug: "alice-one" }))
        .status,
    ).toBe(409);

    // Alice changes slug -> old slug redirects to new slug while published
    const changed = await request(app)
      .put("/api/public-profile/me")
      .set(alice.auth)
      .send({ slug: "alice-renamed", headline: "Senior Engineer" });
    expect(changed.status).toBe(200);
    const oldLookup = await request(app).get("/api/public-profile/alice-one");
    expect(oldLookup.status).toBe(200);
    expect(oldLookup.body.redirectTo).toBe("alice-renamed");

    // Bob cannot hijack Alice's active redirect while published
    expect(
      (await request(app).put("/api/public-profile/me").set(bob.auth).send({ slug: "alice-one" }))
        .status,
    ).toBe(409);

    // Unpublish blocks both current slug and old redirect
    await request(app).post("/api/public-profile/unpublish").set(alice.auth);
    expect((await request(app).get("/api/public-profile/alice-renamed")).status).toBe(404);
    expect((await request(app).get("/api/public-profile/alice-one")).status).toBe(404);
  });

  it("enforces in-memory rate limiting on public slug check endpoint", async () => {
    let lastStatus = 200;
    for (let i = 0; i < 65; i += 1) {
      const res = await request(app).get("/api/public-profile/check-slug/rate-test");
      lastStatus = res.status;
      if (lastStatus === 429) {
        expect(res.body.error.code).toBe("RATE_LIMITED");
        expect(res.headers["retry-after"]).toBeTruthy();
        break;
      }
    }
    expect(lastStatus).toBe(429);
  });

  it("auto-populates suggestedDraft safely, preserves manual overrides on sync, supports customization & enforces tier gating", async () => {
    const dev = await registerUser("Priya Nair", "priya-private@example.com");

    await request(app).put("/api/profile").set(dev.auth).send({
      summary: "Original Career Profile summary.",
      preferredRoles: ["Backend Engineer", "Platform Engineer"],
      location: "Bengaluru",
      availability: "Immediate",
    });
    await request(app).post("/api/profile/skills").set(dev.auth).send({ name: "Node.js" });
    await request(app).post("/api/profile/skills").set(dev.auth).send({ name: "PostgreSQL" });
    const proj1 = (
      await request(app).post("/api/profile/projects").set(dev.auth).send({
        name: "PayFlow",
        description: "Payment orchestration engine.",
        technologies: ["Node.js", "PostgreSQL"],
        projectUrl: "https://payflow.example.com",
      })
    ).body.project.id as string;
    await request(app).post("/api/profile/links").set(dev.auth).send({
      label: "GitHub",
      url: "https://github.com/priya",
      category: "GITHUB",
      isActive: true,
    });
    await request(app).post("/api/profile/links").set(dev.auth).send({
      label: "Resume PDF",
      url: "https://resume.example.com/priya.pdf",
      category: "RESUME",
      isActive: true,
    });

    // 1. GET /me auto-populates suggestedDraft without exposing private email, phone, or resume link
    const me = await request(app).get("/api/public-profile/me").set(dev.auth);
    expect(me.status).toBe(200);
    expect(me.body.settings).toBeNull();
    expect(me.body.suggestedDraft.headline).toBe("Backend Engineer | Platform Engineer");
    expect(me.body.suggestedDraft.about).toBe("Original Career Profile summary.");
    expect(me.body.suggestedDraft.visibleSections.projects).toBe(true);
    expect(me.body.suggestedDraft.visibleSections.skills).toBe(true);
    expect(me.body.suggestedDraft.visibleSections.contactEmail).toBe(false);
    expect(me.body.suggestedDraft.visibleSections.contactPhone).toBe(false);
    expect(me.body.suggestedDraft.visibleSections.resumeLink).toBe(false);
    expect(me.body.suggestedDraft.featuredProjectIds).toContain(proj1);
    expect(me.body.completeness.score).toBeGreaterThanOrEqual(70);

    // 2. FREE user blocked server-side from saving PRO/BUSINESS template
    const blocked = await request(app).put("/api/public-profile/me").set(dev.auth).send({
      slug: "priya-nair",
      templateId: "bento",
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("TEMPLATE_UPGRADE_REQUIRED");

    // 3. Save manual overrides + customization + certs + achievements + opt-in phone
    const saved = await request(app)
      .put("/api/public-profile/me")
      .set(dev.auth)
      .send({
        slug: "priya-nair",
        templateId: "profile-card",
        theme: "obsidian",
        accentColor: "emerald",
        fontFamily: "serif",
        displayName: "Priya N.",
        headline: "Custom Staff Backend Headline",
        about: "Custom public portfolio intro.",
        publicPhone: "+91 98765 43210",
        showPhone: true,
        certifications: [{ title: "AWS Solutions Architect", issuer: "AWS", date: "2025" }],
        achievements: [{ title: "Reduced p99 latency", metric: "42%" }],
        visibleSections: {
          ...me.body.suggestedDraft.visibleSections,
          certifications: true,
          achievements: true,
          contactPhone: true,
        },
      });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.overriddenFields).toContain("headline");
    expect(saved.body.settings.overriddenFields).toContain("about");
    expect(saved.body.settings.overriddenFields).toContain("displayName");
    expect(saved.body.settings.accentColor).toBe("emerald");
    expect(saved.body.settings.fontFamily).toBe("serif");

    // 4. Add a new project & update Career Profile summary, then explicitly sync
    await request(app).put("/api/profile").set(dev.auth).send({
      summary: "Updated private summary in Career Profile.",
    });
    await request(app).post("/api/profile/projects").set(dev.auth).send({
      name: "QueueLite",
      description: "Lightweight job runner.",
      technologies: ["TypeScript"],
    });
    await request(app).post("/api/public-profile/publish").set(dev.auth);

    const syncRes = await request(app).post("/api/public-profile/sync").set(dev.auth);
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.diff.addedProjects).toBe(1);
    expect(syncRes.body.settings.headline).toBe("Custom Staff Backend Headline");
    expect(syncRes.body.settings.about).toBe("Custom public portfolio intro.");
    expect(syncRes.body.settings.displayName).toBe("Priya N.");
    expect(syncRes.body.diff.preservedOverrides).toContain("headline");

    // 5. Public portfolio exposes only approved fields (phone opt-in respected, account email stripped)
    const pub = await request(app).get("/api/public-profile/priya-nair");
    expect(pub.status).toBe(200);
    expect(pub.body.portfolio.name).toBe("Priya N.");
    expect(pub.body.portfolio.headline).toBe("Custom Staff Backend Headline");
    expect(pub.body.portfolio.contactPhone).toBe("+91 98765 43210");
    expect(pub.body.portfolio.contactEmail).toBeNull();
    expect(pub.body.portfolio.certifications).toHaveLength(1);
    expect(pub.body.portfolio.achievements).toHaveLength(1);
    expect(pub.body.portfolio.projects.map((p: { name: string }) => p.name)).toContain("QueueLite");
    expect(JSON.stringify(pub.body)).not.toContain("priya-private@example.com");
  });
});
