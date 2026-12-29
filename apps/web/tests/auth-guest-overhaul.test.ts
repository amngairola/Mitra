import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { GUEST_UPGRADE_PROMPT_MESSAGE } from "@applyflow/shared";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn(async () => ({ googleIdToken: "mock-google-id-token-overhaul" })),
}));

import { POST as googleBridgePost } from "../src/app/api/auth/backend-google/route";
import {
  clearSingleFlightGoogleExchange,
  runSingleFlightGoogleExchange,
} from "../src/lib/single-flight-google";

function startStubBackend(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => handler(req, res));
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

describe("Mitraa Auth Overhaul — Google Single-Flight, Bridge & Guest Mode UI", () => {
  let stubServer: { url: string; close: () => Promise<void> };
  let nextMode: "ok" | "unreachable_html_503" = "ok";
  const prevBackendEnv = process.env.BACKEND_API_URL;
  const prevAuthSecret = process.env.AUTH_SECRET;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "overhaul-test-auth-secret-minimum-32-chars";
    stubServer = await startStubBackend((req, res) => {
      if (req.url === "/api/auth/google" && nextMode === "unreachable_html_503") {
        res.writeHead(503, { "Content-Type": "text/html" });
        res.end("<html><body>Service Waking Up</body></html>");
        return;
      }
      if (req.url === "/api/auth/google") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": "applyflow_refresh_token=g-rt-1; Path=/api/auth; HttpOnly; SameSite=Lax",
        });
        res.end(
          JSON.stringify({
            user: {
              id: "g1",
              name: "Google Tester",
              email: "tester@example.com",
              authProvider: "GOOGLE",
              isGuest: false,
            },
            accessToken: "g-at-1",
            expiresIn: "15m",
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    process.env.BACKEND_API_URL = stubServer.url;
  });

  afterAll(async () => {
    process.env.BACKEND_API_URL = prevBackendEnv;
    if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuthSecret;
    await stubServer.close();
  });

  it("deduplicates React Strict Mode Google session exchanges into one request and preserves result", async () => {
    clearSingleFlightGoogleExchange();
    let calls = 0;
    const mockAuth = {
      user: {
        id: "u-strict",
        name: "Strict Mode User",
        email: "strict@example.com",
        authProvider: "GOOGLE" as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      accessToken: "at-strict",
      expiresIn: "15m",
    };

    const fetcher = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return mockAuth;
    };

    const [res1, res2] = await Promise.all([
      runSingleFlightGoogleExchange(fetcher),
      runSingleFlightGoogleExchange(fetcher),
    ]);

    expect(calls).toBe(1);
    expect(res1.accessToken).toBe("at-strict");
    expect(res2.accessToken).toBe("at-strict");
    clearSingleFlightGoogleExchange();
  });

  it("preserves Auth.js cookie on transient 503 HTML cold-start responses and clears it on success", async () => {
    nextMode = "unreachable_html_503";
    const transientReq = new NextRequest("http://localhost:3000/api/auth/backend-google", {
      method: "POST",
      headers: { Cookie: "authjs.session-token=valid-jwe" },
    });
    const transientRes = await googleBridgePost(transientReq);
    expect(transientRes.status).toBe(503);
    const transientJson = await transientRes.json();
    expect(transientJson.error.code).toBe("BACKEND_UNAVAILABLE");
    const transientCookies = transientRes.headers.getSetCookie();
    expect(
      transientCookies.some((c) => c.startsWith("authjs.session-token=;")),
      "Should NOT wipe temporary Google cookie on transient 503 so Retry succeeds immediately",
    ).toBe(false);

    nextMode = "ok";
    const okReq = new NextRequest("http://localhost:3000/api/auth/backend-google", {
      method: "POST",
      headers: { Cookie: "authjs.session-token=valid-jwe" },
    });
    const okRes = await googleBridgePost(okReq);
    expect(okRes.status).toBe(200);
    const okCookies = okRes.headers.getSetCookie();
    expect(okCookies.some((c) => c.startsWith("applyflow_refresh_token=g-rt-1"))).toBe(true);
    expect(okCookies.some((c) => c.startsWith("authjs.session-token=;"))).toBe(true);
  });

  it("removes all password/register UI and enforces Google + Guest UX and upgrade prompt text", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");

    expect(
      fs.existsSync(path.resolve(__dirname, "../src/components/features/auth/register-form.tsx")),
    ).toBe(false);
    expect(
      fs.existsSync(path.resolve(__dirname, "../src/lib/schemas/auth.schema.ts")),
    ).toBe(false);

    const registerPageSrc = read("../src/app/(auth)/register/page.tsx");
    expect(registerPageSrc).toContain('redirect("/login")');

    const loginFormSrc = read("../src/components/features/auth/login-form.tsx");
    expect(loginFormSrc).toContain("Continue with Google");
    expect(loginFormSrc).toContain("Continue as Guest");
    expect(loginFormSrc).toContain("GUEST_SESSION_EXPIRED");
    expect(loginFormSrc).not.toContain('type="password"');
    expect(loginFormSrc).not.toContain("DEMO_LOGIN_CREDENTIALS");

    const completePageSrc = read("../src/app/(auth)/auth/google/complete/page.tsx");
    expect(completePageSrc).toContain("runSingleFlightGoogleExchange");
    expect(completePageSrc).toContain("Verifying your identity...");
    expect(completePageSrc).toContain("Securing your session...");
    expect(completePageSrc).toContain("Redirecting to Mitraa...");
    expect(completePageSrc).toContain("Retry");
    expect(completePageSrc).toContain("Back to Sign In");
    expect(completePageSrc).toContain("Continue as Guest");

    const guestDialogSrc = read("../src/components/auth/guest-upgrade-dialog.tsx");
    expect(guestDialogSrc).toContain("GUEST_UPGRADE_PROMPT_MESSAGE");
    expect(GUEST_UPGRADE_PROMPT_MESSAGE).toBe(
      "Create your free account with Google to unlock this feature and save your progress.",
    );

    const shellSrc = read("../src/components/layout/dashboard-shell.tsx");
    expect(shellSrc).toContain("Demo Mode");
    expect(shellSrc).toContain("Continue with Google");
    expect(shellSrc).toContain("GuestUpgradeProvider");
  });
});
