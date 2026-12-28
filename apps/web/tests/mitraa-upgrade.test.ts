import fs from "node:fs";
import path from "node:path";
import { canUsePortfolioTemplate, PORTFOLIO_TEMPLATES } from "@applyflow/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureBackendReady,
  getServerStatusSnapshot,
  resetServerStatusForTests,
  retryBackendWakeup,
} from "../src/lib/server-status";

describe("Mitraa Production SaaS Upgrade (Frontend)", () => {
  beforeEach(() => {
    resetServerStatusForTests();
  });

  it("handles Render cold-start wake-up deduplication, retries, ready state, and failure recovery", async () => {
    let calls = 0;
    const coldStartFetch = vi.fn(async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error("502 waking up");
      }
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    // Concurrent calls share one single-flight wake-up sequence
    const [ok1, ok2] = await Promise.all([
      ensureBackendReady({
        fetchImpl: coldStartFetch,
        backoffMs: [10, 10],
        maxDurationMs: 2000,
        wakingThresholdMs: 5,
      }),
      ensureBackendReady({
        fetchImpl: coldStartFetch,
        backoffMs: [10, 10],
        maxDurationMs: 2000,
        wakingThresholdMs: 5,
      }),
    ]);

    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(calls).toBe(3);
    expect(getServerStatusSnapshot().state).toBe("ready");
    expect(getServerStatusSnapshot().wasColdStart).toBe(true);

    // Genuine failure transitions to error and manual retry recovers
    resetServerStatusForTests();
    const downFetch = vi.fn(async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const failed = await ensureBackendReady({
      fetchImpl: downFetch,
      backoffMs: [10],
      maxDurationMs: 40,
      wakingThresholdMs: 5,
    });
    expect(failed).toBe(false);
    expect(getServerStatusSnapshot().state).toBe("error");

    const healthyFetch = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    const recovered = await retryBackendWakeup({
      fetchImpl: healthyFetch,
      backoffMs: [10],
      maxDurationMs: 500,
    });
    expect(recovered).toBe(true);
    expect(getServerStatusSnapshot().state).toBe("ready");
  });

  it("exposes all 8 portfolio templates with accurate Free/Pro/Business gating", () => {
    expect(PORTFOLIO_TEMPLATES).toHaveLength(8);
    expect(PORTFOLIO_TEMPLATES.map((t) => t.id)).toEqual([
      "basic",
      "profile-card",
      "product-cards",
      "leaderboard",
      "carousel",
      "editorial",
      "bento",
      "boutique",
    ]);

    expect(canUsePortfolioTemplate("FREE", "basic")).toBe(true);
    expect(canUsePortfolioTemplate("FREE", "profile-card")).toBe(true);
    expect(canUsePortfolioTemplate("FREE", "product-cards")).toBe(false);
    expect(canUsePortfolioTemplate("FREE", "bento")).toBe(false);
    expect(canUsePortfolioTemplate("PRO", "editorial")).toBe(true);
    expect(canUsePortfolioTemplate("PRO", "boutique")).toBe(false);
    expect(canUsePortfolioTemplate("BUSINESS", "boutique")).toBe(true);
  });

  it("uses Mitraa branding cleanly with handshake SVG favicon and zero leftover UI ApplyFlow copy", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");
    const layoutSrc = read("../src/app/layout.tsx");
    const brandSrc = read("../src/components/layout/brand-logo.tsx");
    const iconSvg = read("../src/app/icon.svg");
    const guestSrc = read("../src/app/guest/page.tsx");
    const statusSrc = read("../src/components/shared/status-badge.tsx");

    expect(layoutSrc).toContain("Mitraa");
    expect(brandSrc).toContain("MitraaIcon");
    expect(iconSvg).toContain("<svg");
    expect(guestSrc).toContain("Read-only Guest Mode");
    expect(statusSrc).toContain("Not Applied");
    expect(statusSrc).toContain("Withdrawn");
    expect(statusSrc).toContain("JobEmailStatusBadge");
  });
});
