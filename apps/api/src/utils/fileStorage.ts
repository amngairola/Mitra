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

export const localDiskResumeStorage: ResumeStorage = {
  async savePdf(userId: string, buffer: Buffer): Promise<string> {
    const baseDir = path.resolve(process.cwd(), env.UPLOAD_DIR);
    await fs.mkdir(baseDir, { recursive: true });
    const safeUserSegment = userId.replace(/[^a-zA-Z0-9_-]/g, "");
    const fileName = `${safeUserSegment}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    const destination = path.resolve(baseDir, fileName);

    // Path traversal defense
    if (!destination.startsWith(baseDir + path.sep)) {
      throw new Error("Invalid upload destination path");
    }

    await fs.writeFile(destination, buffer, { mode: 0o600 });
    return `${RESUME_URL_PREFIX}${fileName}`;
  },

  async readFile(fileUrl: string): Promise<Buffer | null> {
    if (!fileUrl.startsWith(RESUME_URL_PREFIX)) return null;
    const fileName = path.basename(fileUrl);
    const baseDir = path.resolve(process.cwd(), env.UPLOAD_DIR);
    const targetPath = path.resolve(baseDir, fileName);

    if (!targetPath.startsWith(baseDir + path.sep)) return null;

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
    const baseDir = path.resolve(process.cwd(), env.UPLOAD_DIR);
    const targetPath = path.resolve(baseDir, fileName);

    if (!targetPath.startsWith(baseDir + path.sep)) return;

    await fs.rm(targetPath, { force: true });
  },
};
