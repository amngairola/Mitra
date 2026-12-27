import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as bffPost, GET as bffGet } from "../src/app/backend/[...path]/route";
import { apiClient, bindAuthTokenHandlers } from "../src/lib/api-client";
import { getBackendBaseUrl, rewriteBackendSetCookie } from "../src/lib/cookie-proxy";
import {
  resetSingleFlightRefreshForTests,
  runSingleFlightRefresh,
} from "../src/lib/single-flight-refresh";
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
      if (req.url === "/api/auth/login") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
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
    const loginReq = new NextRequest("http://localhost:3000/backend/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "missing@example.com", password: "bad" }),
    });
    const loginRes = await bffPost(loginReq, { params: Promise.resolve({ path: ["auth", "login"] }) });
    expect(loginRes.status).toBe(401);
    const loginJson = await loginRes.json();
    expect(loginJson.error.message).toBe("Invalid email or password.");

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
    }
  });
});
