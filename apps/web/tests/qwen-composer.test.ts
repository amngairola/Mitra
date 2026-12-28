import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  mapOutreachToneToTemplateTone,
  OUTREACH_TONE_OPTIONS,
  REFINEMENT_ACTIONS,
} from "../src/lib/outreach-config";

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("Qwen3 Email Composer & Frontend Security", () => {
  it("supports all 5 required tones and maps them cleanly to starter templates", () => {
    const values = OUTREACH_TONE_OPTIONS.map((t) => t.value);
    expect(values).toEqual([
      "professional_direct",
      "friendly_conversational",
      "technical_detailed",
      "startup_focused",
      "concise_confident",
    ]);
    expect(mapOutreachToneToTemplateTone("friendly_conversational")).toBe("friendly");
    expect(mapOutreachToneToTemplateTone("concise_confident")).toBe("concise");
    expect(mapOutreachToneToTemplateTone("startup_focused")).toBe("concise");
    expect(mapOutreachToneToTemplateTone("professional_direct")).toBe("professional");
    expect(mapOutreachToneToTemplateTone("technical_detailed")).toBe("professional");
  });

  it("includes all required draft refinement actions", () => {
    const actions = REFINEMENT_ACTIONS.map((a) => a.action);
    expect(actions).toContain("rewrite");
    expect(actions).toContain("shorten");
    expect(actions).toContain("expand");
    expect(actions).toContain("make_technical");
    expect(actions).toContain("make_conversational");
    expect(actions).toContain("improve_subject");
  });

  it("never exposes HF_TOKEN or NEXT_PUBLIC_HF_* anywhere in apps/web/src", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcRoot);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, file).not.toContain("HF_TOKEN");
      expect(content, file).not.toContain("NEXT_PUBLIC_HF_");
      expect(content, file).not.toContain("router.huggingface.co");
    }
  });

  it("renders subtle provider badge copy in composer and outreach workspace", () => {
    const controls = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/emails/outreach-controls.tsx"),
      "utf8",
    );
    expect(controls).toContain("Qwen3 generated");
    expect(controls).toContain("Gemini fallback generated");

    const composer = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/features/emails/email-composer.tsx"),
      "utf8",
    );
    expect(composer).toContain("EmailProviderBadge");
    expect(composer).toContain("RefinementActionBar");
    expect(composer).toContain("General professional email");
  });
});
