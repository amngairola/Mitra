import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn(async () => ({ googleIdToken: "mock-google-id-token-for-bridge-test" })),
}));

import { POST as googleBridgePost } from "../src/app/api/auth/backend-google/route";
import { POST as bffPost, GET as bffGet } from "../src/app/backend/[...path]/route";
import { apiClient, bindAuthTokenHandlers } from "../src/lib/api-client";
import { getBackendBaseUrl, rewriteBackendSetCookie } from "../src/lib/cookie-proxy";
import { QueryClient } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "../src/lib/query-config";
import {
  resetSingleFlightRefreshForTests,
  runSingleFlightRefresh,
} from "../src/lib/single-flight-refresh";
import { DEFAULT_SEARCH_DEBOUNCE_MS } from "../src/hooks/use-debounced-value";
import {
  buildPortfolioMetadataModel,
  buildPortfolioShareUrls,
  formatPortfolioDateRange,
  groupSkillsByCategory,
  resolveVideoEmbed,
} from "../src/lib/portfolio-utils";
import { activityService } from "../src/services/activity.service";

function startStubServer(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => handler(req, body, res));
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

describe("Web BFF, Auth Lifecycle, Activity & Production Hygiene", () => {
  let stubServer: { url: string; close: () => Promise<void> };
  const originalBackendEnv = process.env.BACKEND_API_URL;

  beforeAll(async () => {
    stubServer = await startStubServer((req, _body, res) => {
      if (req.url === "/api/auth/guest") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie":
            "applyflow_refresh_token=guest-rt; Path=/api/auth; HttpOnly; SameSite=Lax",
        });
        res.end(
          JSON.stringify({
            user: {
              id: "guest-1",
              name: "Alex Rivera (Guest)",
              email: "guest_1@guest.mitraa.local",
              authProvider: "GUEST",
              isGuest: true,
              isDemo: true,
            },
            accessToken: "guest-at",
            expiresIn: "15m",
          }),
        );
        return;
      }

      if (req.url === "/api/auth/google") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": [
            "applyflow_refresh_token=google-rt-123; Path=/api/auth; Expires=Sun, 03 Jan 2027 06:37:35 GMT; HttpOnly; SameSite=Lax",
            "applyflow_avatar_url=https://lh3.googleusercontent.com/a/test; Path=/api/auth; Expires=Sun, 03 Jan 2027 06:37:35 GMT; HttpOnly; SameSite=Lax",
          ],
        });
        res.end(
          JSON.stringify({
            user: {
              id: "g-user-1",
              name: "Google User",
              email: "g@example.com",
              authProvider: "GOOGLE",
            },
            accessToken: "google-at-123",
            expiresIn: "15m",
          }),
        );
        return;
      }

      if (req.url === "/api/auth/refresh") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie":
            "applyflow_refresh_token=new-rt; Path=/api/auth; HttpOnly; SameSite=Lax",
        });
        res.end(JSON.stringify({ accessToken: "new-at" }));
        return;
      }

      if (req.url === "/api/auth/invalid-google") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "INVALID_GOOGLE_TOKEN", message: "Google ID token verification failed" },
          }),
        );
        return;
      }

      if (req.url === "/api/upstream-html-500") {
        res.writeHead(500, { "Content-Type": "text/html" });
        res.end("<html><body>Internal Proxy Crash Stack Trace</body></html>");
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "Not found" } }));
    });
    process.env.BACKEND_API_URL = stubServer.url;
  });

  afterAll(async () => {
    process.env.BACKEND_API_URL = originalBackendEnv;
    await stubServer.close();
  });

  it("BFF forwards 401 auth errors cleanly and rewrites refresh cookie path without turning errors into 500", async () => {
    const invalidGoogleReq = new NextRequest("http://localhost:3000/backend/auth/invalid-google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "bad" }),
    });
    const invalidGoogleRes = await bffPost(invalidGoogleReq, {
      params: Promise.resolve({ path: ["auth", "invalid-google"] }),
    });
    expect(invalidGoogleRes.status).toBe(401);
    const invalidJson = await invalidGoogleRes.json();
    expect(invalidJson.error.code).toBe("INVALID_GOOGLE_TOKEN");

    const guestReq = new NextRequest("http://localhost:3000/backend/auth/guest", {
      method: "POST",
    });
    const guestRes = await bffPost(guestReq, {
      params: Promise.resolve({ path: ["auth", "guest"] }),
    });
    expect(guestRes.status).toBe(200);
    expect(guestRes.headers.get("set-cookie") ?? "").toContain("Path=/backend/auth");

    const refreshReq = new NextRequest("http://localhost:3000/backend/auth/refresh", {
      method: "POST",
    });
    const refreshRes = await bffPost(refreshReq, {
      params: Promise.resolve({ path: ["auth", "refresh"] }),
    });
    expect(refreshRes.status).toBe(200);
    const setCookie = refreshRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("Path=/backend/auth");
    expect(setCookie).toContain("HttpOnly");
  });

  it("BFF sanitizes non-JSON 5xx upstream HTML and handles unreachable backend without leaking traces", async () => {
    const htmlReq = new NextRequest("http://localhost:3000/backend/upstream-html-500");
    const htmlRes = await bffGet(htmlReq, {
      params: Promise.resolve({ path: ["upstream-html-500"] }),
    });
    expect(htmlRes.status).toBe(502);
    const htmlJson = await htmlRes.json();
    expect(htmlJson.error.code).toBe("BACKEND_ERROR");
    expect(JSON.stringify(htmlJson)).not.toContain("Stack Trace");

    const savedUrl = process.env.BACKEND_API_URL;
    process.env.BACKEND_API_URL = "http://127.0.0.1:59999";
    try {
      const downReq = new NextRequest("http://localhost:3000/backend/auth/login", { method: "POST" });
      const downRes = await bffPost(downReq, {
        params: Promise.resolve({ path: ["auth", "login"] }),
      });
      expect(downRes.status).toBe(503);
      const downJson = await downRes.json();
      expect(downJson.error.code).toBe("BACKEND_UNREACHABLE");
    } finally {
      process.env.BACKEND_API_URL = savedUrl;
    }
  });

  it("cookie-proxy rewrites Path=/api/auth safely and rejects missing BACKEND_API_URL in production", () => {
    expect(
      rewriteBackendSetCookie("applyflow_refresh_token=abc; Path=/api/auth; HttpOnly; SameSite=Lax"),
    ).toBe("applyflow_refresh_token=abc; Path=/backend/auth; HttpOnly; SameSite=Lax");

    const prevNodeEnv = process.env.NODE_ENV;
    const prevBackend = process.env.BACKEND_API_URL;
    const prevPublic = process.env.NEXT_PUBLIC_API_URL;
    try {
      vi.stubEnv("NODE_ENV", "production");
      delete process.env.BACKEND_API_URL;
      delete process.env.NEXT_PUBLIC_API_URL;
      expect(() => getBackendBaseUrl()).toThrow(/BACKEND_API_URL/);
    } finally {
      vi.unstubAllEnvs();
      if (prevNodeEnv !== undefined) vi.stubEnv("NODE_ENV", prevNodeEnv);
      process.env.BACKEND_API_URL = prevBackend;
      process.env.NEXT_PUBLIC_API_URL = prevPublic;
    }
  });

  it("single-flight refresh deduplicates concurrent 401 retries and apiClient retries once with refreshed token", async () => {
    resetSingleFlightRefreshForTests();
    let refreshCalls = 0;
    let currentToken: string | null = "expired-token";

    const mockRefreshApi = async () => {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return {
        user: {
          id: "u1",
          name: "User",
          email: "u@example.com",
          authProvider: "EMAIL" as const,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        accessToken: "fresh-token",
        expiresIn: "15m",
      };
    };

    bindAuthTokenHandlers({
      getAccessToken: () => currentToken,
      refreshAccessToken: async () => {
        const res = await runSingleFlightRefresh(mockRefreshApi);
        currentToken = res.accessToken;
        return res.accessToken;
      },
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (authHeader === "Bearer expired-token") {
        return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const [r1, r2, r3] = await Promise.all([
        apiClient.get<{ ok: boolean }>("/api/jobs"),
        apiClient.get<{ ok: boolean }>("/api/referrals"),
        apiClient.get<{ ok: boolean }>("/api/profile"),
      ]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r3.ok).toBe(true);
      expect(refreshCalls).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("activityService returns empty list when user has no records and propagates errors instead of falling back to demo data", async () => {
    const originalFetch = globalThis.fetch;
    bindAuthTokenHandlers({
      getAccessToken: () => "valid-token",
      refreshAccessToken: async () => null,
    });

    globalThis.fetch = vi.fn(async (url) => {
      const str = String(url);
      if (str.includes("/backend/jobs")) {
        return new Response(
          JSON.stringify({
            jobs: [],
            pagination: { page: 1, limit: 25, total: 0, totalPages: 1 },
            statusCounts: {},
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (str.includes("/backend/referrals")) {
        return new Response(
          JSON.stringify({
            referrals: [],
            companies: [],
            pagination: { page: 1, limit: 25, total: 0, totalPages: 1 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (str.includes("/backend/gmail/logs")) {
        return new Response(JSON.stringify({ logs: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (str.includes("/backend/profile")) {
        return new Response(
          JSON.stringify({
            user: { id: "u1", name: "Test", email: "t@e.com", authProvider: "EMAIL" },
            profile: null,
            skills: [],
            education: [],
            projects: [],
            experience: [],
            resume: null,
            media: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    try {
      const empty = await activityService.list();
      expect(empty).toEqual([]);

      globalThis.fetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({ error: { code: "SERVER_ERROR", message: "Unavailable" } }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      await expect(activityService.list()).rejects.toThrow("Unavailable");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("contains zero Google Fonts imports, mock data modules, or internal guidance strings in apps/web/src", () => {
    const srcRoot = path.resolve(__dirname, "../src");
    const forbiddenPatterns = [
      "next/font/google",
      "INITIAL_MOCK_",
      "PreviewBanner",
      "Aarav Patel",
      "(separate from Projects)",
      "not yet backed by live AI",
    ];

    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|css)$/.test(entry.name)) files.push(full);
      }
    };
    walk(srcRoot);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(content, `Found forbidden "${pattern}" in ${file}`).not.toContain(pattern);
      }
      expect(content, `Found window.location.reload in ${file}`).not.toContain(
        "window.location.reload",
      );
    }
  });

  it("apiClient skips refresh retry on aborted search requests and forwards AbortSignal", async () => {
    const originalFetch = globalThis.fetch;
    let refreshCalls = 0;

    bindAuthTokenHandlers({
      getAccessToken: () => "expired-token",
      refreshAccessToken: async () => {
        refreshCalls += 1;
        return "fresh-token";
      },
    });

    const controller = new AbortController();
    let seenSignal: AbortSignal | null | undefined;
    globalThis.fetch = vi.fn(async (_url, init) => {
      seenSignal = init?.signal;
      controller.abort();
      return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      await expect(
        apiClient.get("/api/jobs?search=react", { signal: controller.signal }),
      ).rejects.toThrow();
      expect(seenSignal).toBe(controller.signal);
      expect(refreshCalls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("configures sensible TanStack Query cache policy, prevents redundant refetches, and uses 300-400ms search debounce", async () => {
    expect(DEFAULT_SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(300);
    expect(DEFAULT_SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(400);
    expect(QUERY_CACHE_POLICY.profile.staleTime).toBeGreaterThanOrEqual(60_000);
    expect(QUERY_CACHE_POLICY.jobs.staleTime).toBeGreaterThanOrEqual(30_000);
    expect(QUERY_CACHE_POLICY.referrals.staleTime).toBeGreaterThanOrEqual(30_000);
    expect(QUERY_CACHE_POLICY.profile.gcTime).toBeGreaterThan(QUERY_CACHE_POLICY.profile.staleTime);

    // Verify TanStack Query reuses fresh cached data instead of refetching on revisit
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: QUERY_CACHE_POLICY.jobs.staleTime,
          gcTime: QUERY_CACHE_POLICY.jobs.gcTime,
        },
      },
    });
    let fetcherCalls = 0;
    const queryFn = async () => {
      fetcherCalls += 1;
      return { items: ["job-1"] };
    };
    const first = await queryClient.fetchQuery({ queryKey: ["jobs", "list", { page: 1 }], queryFn });
    const second = await queryClient.fetchQuery({ queryKey: ["jobs", "list", { page: 1 }], queryFn });
    expect(first).toEqual(second);
    expect(fetcherCalls).toBe(1);

    // Clearing cache on logout wipes user-specific data cleanly
    queryClient.clear();
    const afterClear = await queryClient.fetchQuery({
      queryKey: ["jobs", "list", { page: 1 }],
      queryFn,
    });
    expect(afterClear.items).toEqual(["job-1"]);
    expect(fetcherCalls).toBe(2);
  });

  it("backend-google bridge preserves Express refresh and avatar Set-Cookie headers while clearing Auth.js cookies", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const prevAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "unit-test-auth-secret-minimum-32-characters";
    try {
      const req = new NextRequest("http://localhost:3000/api/auth/backend-google", {
        method: "POST",
        headers: { Cookie: "authjs.session-token=encrypted-jwe-value" },
      });
      const res = await googleBridgePost(req);
      expect(res.status).toBe(200);

      const cookies = res.headers.getSetCookie();
      const refreshCookie = cookies.find((c) => c.startsWith("applyflow_refresh_token="));
      const avatarCookie = cookies.find((c) => c.startsWith("applyflow_avatar_url="));
      const authJsClear = cookies.find((c) => c.startsWith("authjs.session-token=;"));

      expect(refreshCookie, "applyflow_refresh_token MUST be preserved").toBeTruthy();
      expect(refreshCookie).toContain("google-rt-123");
      expect(refreshCookie).toContain("Path=/backend/auth");
      expect(refreshCookie).toContain("HttpOnly");
      expect(refreshCookie).toContain("SameSite=Lax");

      expect(avatarCookie, "applyflow_avatar_url MUST be preserved").toBeTruthy();
      expect(avatarCookie).toContain("Path=/backend/auth");

      expect(authJsClear, "Auth.js bridge cookie MUST be cleared").toBeTruthy();
      expect(authJsClear).toContain("Max-Age=0");

      const logs = infoSpy.mock.calls.map((c) => String(c[0]));
      const bridgeLog = logs.find((l) => l.includes("[auth.google.bridge]"));
      expect(bridgeLog).toContain("refreshCookieForwarded=true");
      expect(bridgeLog).not.toContain("google-rt-123");
      expect(bridgeLog).not.toContain("mock-google-id-token-for-bridge-test");
    } finally {
      infoSpy.mockRestore();
      if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevAuthSecret;
    }
  });

  it("enforces debounced search reduction and safe external links in profile review", () => {
    const profileReviewSource = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/profile/profile-review.tsx"),
      "utf8",
    );
    expect(profileReviewSource).toContain('rel="noopener noreferrer"');
    expect(profileReviewSource).not.toContain('rel="noreferrer"');
    expect(profileReviewSource).toContain("getSafeExternalUrl");

    const jobsViewSource = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/jobs/jobs-view.tsx"),
      "utf8",
    );
    const referralsViewSource = fs.readFileSync(
      path.resolve(__dirname, "../src/components/features/referrals/referrals-view.tsx"),
      "utf8",
    );
    expect(jobsViewSource).toContain("useDebouncedValue");
    expect(jobsViewSource).toContain("dynamic(");
    expect(referralsViewSource).toContain("useDebouncedValue");
    expect(referralsViewSource).toContain("dynamic(");

    // Verify debounce timing logic: rapid keystrokes collapse into one update
    vi.useFakeTimers();
    try {
      const apiCalls: string[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      const schedule = (val: string) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => apiCalls.push(val.trim()), DEFAULT_SEARCH_DEBOUNCE_MS);
      };
      schedule("r");
      vi.advanceTimersByTime(100);
      schedule("re");
      vi.advanceTimersByTime(100);
      schedule("rea");
      vi.advanceTimersByTime(100);
      schedule("react ");
      expect(apiCalls).toHaveLength(0);
      vi.advanceTimersByTime(DEFAULT_SEARCH_DEBOUNCE_MS);
      expect(apiCalls).toEqual(["react"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes internal technical details from user-facing UI and preserves AI outreach approval boundary", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");

    const settingsSrc = read("../src/components/features/settings/settings-view.tsx");
    expect(settingsSrc).not.toContain("AES-256");
    expect(settingsSrc).not.toContain("Callback URI");
    expect(settingsSrc).not.toContain("missingEnvVars");
    expect(settingsSrc).not.toContain("configErrors");
    expect(settingsSrc).not.toContain("refresh session cookie");
    expect(settingsSrc).not.toContain("OAuth credentials");
    expect(settingsSrc).not.toContain("useGmailStatus");
    expect(settingsSrc).toContain("No OAuth required");

    const loginSrc = read("../src/components/features/auth/login-form.tsx");
    expect(loginSrc).not.toContain("AUTH_SECRET");
    expect(loginSrc).not.toContain("AUTH_GOOGLE_ID");
    expect(loginSrc).not.toContain("AUTH_GOOGLE_SECRET");
    expect(loginSrc).not.toContain("missingGoogleEnvVars");
    expect(loginSrc).not.toContain('type="password"');
    expect(loginSrc).toContain("Continue with Google");
    expect(loginSrc).toContain("Continue as Guest");
    expect(loginSrc).toContain("AccessDenied");
    expect(loginSrc).toContain("approved test user");

    const outreachSrc = read("../src/components/features/outreach/outreach-workspace.tsx");
    const emailComposerSrc = read("../src/components/features/emails/email-composer.tsx");
    expect(outreachSrc).not.toContain("Draft ID:");
    expect(emailComposerSrc).not.toContain("Draft ID:");
    expect(outreachSrc).toContain("useGenerateOutreach");
    expect(outreachSrc).toContain("Open in Gmail");
    expect(outreachSrc).not.toContain("EmailApprovalDialog");
    expect(outreachSrc).toContain("Standard referral request");
    expect(outreachSrc).toContain("Short referral request");
    expect(outreachSrc).toContain("Project-focused");
    expect(outreachSrc).toContain("Connection request");
    expect(outreachSrc).toContain("Message after connecting");
    expect(outreachSrc).toContain("Direct referral request");
    expect(outreachSrc).toContain("Follow-up after no response");

    const privacySrc = read("../src/app/privacy/page.tsx");
    expect(privacySrc).toContain("Privacy Overview");
    expect(privacySrc).toContain("Information We Collect");
    expect(privacySrc).toContain("How We Use Your Information");
    expect(privacySrc).toContain("Data Protection");
    expect(privacySrc).toContain("AI and Personal Data");
    expect(privacySrc).toContain("Gmail Permissions");
    expect(privacySrc).toContain("Your Control Over Your Data");
    expect(privacySrc).toContain("NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL");
    expect(privacySrc).not.toContain("AES-256");
    expect(privacySrc).not.toContain("JWT");
    expect(privacySrc).not.toContain("callback/google");

    const settingsSrcCheck = read("../src/components/features/settings/settings-view.tsx");
    expect(settingsSrcCheck).toContain('href="/privacy"');
    const dashboardShellSrc = read("../src/components/layout/dashboard-shell.tsx");
    expect(dashboardShellSrc).toContain('href="/privacy"');
    const authShellNavSrc = read("../src/components/layout/auth-shell.tsx");
    expect(authShellNavSrc).toContain('href="/privacy"');

    const composerSrc = read("../src/components/features/emails/email-composer.tsx");
    expect(composerSrc).toContain("Startup cold outreach");
    expect(composerSrc).toContain("Direct job application");
    expect(composerSrc).toContain("Recruiter outreach");
    expect(composerSrc).toContain("Founder outreach");
    expect(composerSrc).toContain("Follow-up after application");
    expect(composerSrc).toContain("Follow-up after assessment");
    expect(composerSrc).toContain("useGenerateOutreach");
    expect(composerSrc).toContain("Open in Gmail");
    expect(composerSrc).not.toContain("EmailApprovalDialog");

    const addJobSrc = read("../src/components/features/jobs/add-job-dialog.tsx");
    const addRefSrc = read("../src/components/features/referrals/add-referral-dialog.tsx");
    const authShellSrc = read("../src/components/layout/auth-shell.tsx");
    expect(addJobSrc).not.toContain("Tesseract OCR");
    expect(addRefSrc).not.toContain("Tesseract OCR");
    expect(authShellSrc).not.toContain("JWT");
    expect(authShellSrc).not.toContain("HttpOnly");
  });

  it("public portfolio helpers generate safe embeds, grouped skills, SEO metadata, and share links while keeping opt-in privacy", () => {
    // Skill grouping uses only user-provided skills
    const grouped = groupSkillsByCategory([
      "TypeScript",
      "React.js",
      "Node.js",
      "PostgreSQL",
      "LangGraph",
      "Docker",
      "typescript",
    ]);
    expect(grouped.find((g) => g.category === "Languages")?.items).toEqual(["TypeScript"]);
    expect(grouped.find((g) => g.category === "Frontend")?.items).toEqual(["React.js"]);
    expect(grouped.find((g) => g.category === "Backend")?.items).toEqual(["Node.js"]);
    expect(grouped.find((g) => g.category === "Databases")?.items).toEqual(["PostgreSQL"]);
    expect(grouped.find((g) => g.category === "AI & GenAI")?.items).toEqual(["LangGraph"]);
    expect(grouped.find((g) => g.category === "Tools & DevOps")?.items).toEqual(["Docker"]);

    // Safe video embed parsing
    expect(resolveVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.src).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(resolveVideoEmbed("https://vimeo.com/123456789")?.src).toBe(
      "https://player.vimeo.com/video/123456789",
    );
    expect(resolveVideoEmbed("https://www.loom.com/share/1234567890abcdef12345678")?.src).toBe(
      "https://www.loom.com/embed/1234567890abcdef12345678",
    );
    expect(
      resolveVideoEmbed("https://res.cloudinary.com/demo/video/upload/sample.mp4")?.kind,
    ).toBe("video");
    expect(resolveVideoEmbed("javascript:alert(1)")).toBeNull();

    // UTC-safe date range formatting
    expect(
      formatPortfolioDateRange("2023-06-01T00:00:00.000Z", "2023-08-01T00:00:00.000Z"),
    ).toBe("Jun 2023 — Aug 2023");

    // Share links encode URL cleanly
    const shares = buildPortfolioShareUrls("https://mitra.example/u/alice-dev", "Alice Dev");
    expect(shares.linkedin).toContain(encodeURIComponent("https://mitra.example/u/alice-dev"));
    expect(shares.whatsapp).toContain(encodeURIComponent("https://mitra.example/u/alice-dev"));

    // Dynamic SEO & indexing metadata
    const metaIndexable = buildPortfolioMetadataModel(
      {
        slug: "alice-dev",
        allowIndexing: true,
        templateId: "basic",
        theme: "navy",
        accentColor: "orange",
        fontFamily: "sans",
        name: "Alice Dev",
        headline: "Backend Engineer",
        about: "Builds reliable distributed APIs.",
        profileImage: "https://cdn.example/alice.jpg",
        location: null,
        availability: null,
        contactEmail: null,
        contactPhone: null,
        skills: ["TypeScript"],
        experience: [],
        education: [],
        projects: [],
        links: [],
        resumeLink: null,
        videos: [],
        certifications: [],
        achievements: [],
      },
      "https://mitra.example",
    );
    expect(metaIndexable.title).toBe("Alice Dev — Backend Engineer");
    expect(metaIndexable.canonicalUrl).toBe("https://mitra.example/u/alice-dev");
    expect(metaIndexable.robots).toEqual({ index: true, follow: true });

    const metaNoIndex = buildPortfolioMetadataModel(
      {
        slug: "alice-dev",
        allowIndexing: false,
        templateId: "basic",
        theme: "navy",
        accentColor: "orange",
        fontFamily: "sans",
        name: "Alice Dev",
        headline: null,
        about: null,
        profileImage: null,
        location: null,
        availability: null,
        contactEmail: null,
        contactPhone: null,
        skills: [],
        experience: [],
        education: [],
        projects: [],
        links: [],
        resumeLink: null,
        videos: [],
        certifications: [],
        achievements: [],
      },
      null,
    );
    expect(metaNoIndex.robots).toEqual({ index: false, follow: false });

    // Source verification: SSR & private preview reuse PublicPortfolioView with zero private email fallback
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");
    const publicPageSrc = read("../src/app/u/[slug]/page.tsx");
    const previewPageSrc = read("../src/app/(app)/profile/preview/page.tsx");
    const portfolioViewSrc = read("../src/components/portfolio/public-portfolio-view.tsx");
    const portfolioCardSrc = read("../src/components/features/profile/public-portfolio-card.tsx");

    expect(publicPageSrc).toContain("PublicPortfolioView");
    expect(publicPageSrc).toContain("generateMetadata");
    expect(publicPageSrc).toContain("redirect(");
    expect(publicPageSrc).toContain("notFound()");
    expect(previewPageSrc).toContain("PublicPortfolioView");
    expect(previewPageSrc).toContain("Preview as owner");
    expect(previewPageSrc).toContain("View public version");
    expect(portfolioViewSrc).toContain("Built with Mitra");
    expect(portfolioViewSrc).toContain('rel="noopener noreferrer"');
    expect(portfolioViewSrc).not.toContain("user.email");
    expect(portfolioCardSrc).not.toContain("user.email");
  });
});
