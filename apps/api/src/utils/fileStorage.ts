import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";

export interface ResumeStorage {
  savePdf(userId: string, buffer: Buffer): Promise<string>;
  readFile?(fileUrl: string): Promise<Buffer | null>;
  deleteFile(fileUrl: string, ownerUserId?: string): Promise<void>;
}

const RESUME_URL_PREFIX = "/uploads/resumes/";

function resolveUploadBaseDir(): string {
  return path.resolve(process.cwd(), env.UPLOAD_DIR);
}

function isPathInside(baseDir: string, targetPath: string): boolean {
  const rel = path.relative(baseDir, targetPath);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export const localDiskResumeStorage: ResumeStorage = {
  async savePdf(userId: string, buffer: Buffer): Promise<string> {
    const baseDir = resolveUploadBaseDir();
    await fs.mkdir(baseDir, { recursive: true });
    const safeUserSegment = userId.replace(/[^a-zA-Z0-9_-]/g, "");
    const fileName = `${safeUserSegment}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    const destination = path.resolve(baseDir, fileName);

    // Path traversal defense (works on root drives like C:\ as well)
    if (!isPathInside(baseDir, destination)) {
      throw new Error("Invalid upload destination path");
    }

    await fs.writeFile(destination, buffer, { mode: 0o600 });
    return `${RESUME_URL_PREFIX}${fileName}`;
  },

  async readFile(fileUrl: string): Promise<Buffer | null> {
    if (!fileUrl.startsWith(RESUME_URL_PREFIX)) return null;
    const fileName = path.basename(fileUrl);
    const baseDir = resolveUploadBaseDir();
    const targetPath = path.resolve(baseDir, fileName);

    if (!isPathInside(baseDir, targetPath)) return null;

    try {
      return await fs.readFile(targetPath);
    } catch {
      return null;
    }
  },

  async deleteFile(fileUrl: string, ownerUserId?: string): Promise<void> {
    if (!fileUrl.startsWith(RESUME_URL_PREFIX)) return;
    const fileName = path.basename(fileUrl);
    if (ownerUserId !== undefined) {
      const safeUserSegment = ownerUserId.replace(/[^a-zA-Z0-9_-]/g, "");
      if (!safeUserSegment || !fileName.startsWith(`${safeUserSegment}-`)) {
        return;
      }
    }
    const baseDir = resolveUploadBaseDir();
    const targetPath = path.resolve(baseDir, fileName);

    if (!isPathInside(baseDir, targetPath)) return;

    await fs.rm(targetPath, { force: true });
  },
};
