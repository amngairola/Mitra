import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWorker } from "tesseract.js";
import { AppError } from "./appError.js";

export type OcrEngine = (tempFilePath: string) => Promise<string>;

export function detectImageExtension(buffer: Buffer): "png" | "jpg" | "webp" | null {
  if (buffer.length < 12) return null;

  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG magic: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }

  // WEBP magic: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

export const defaultTesseractOcrEngine: OcrEngine = async (tempFilePath: string) => {
  const worker = await createWorker("eng");
  try {
    const result = await worker.recognize(tempFilePath);
    return (result.data.text ?? "").trim();
  } finally {
    await worker.terminate().catch(() => undefined);
  }
};

/**
 * Validates image magic bytes, writes to a restricted temporary file, executes OCR,
 * and ALWAYS deletes the temporary file afterwards (screenshots are never persisted).
 */
export async function extractTextFromScreenshot(
  buffer: Buffer,
  ocrEngine: OcrEngine = defaultTesseractOcrEngine,
): Promise<string> {
  const ext = detectImageExtension(buffer);
  if (!ext) {
    throw new AppError(
      400,
      "INVALID_IMAGE_FILE",
      "Uploaded file is not a valid PNG, JPEG, or WEBP image",
    );
  }

  const tempDir = path.join(os.tmpdir(), "applyflow-ocr");
  await fs.mkdir(tempDir, { recursive: true });
  const tempFilePath = path.join(
    tempDir,
    `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${ext}`,
  );

  // Defense-in-depth path containment check
  const rel = path.relative(path.resolve(tempDir), path.resolve(tempFilePath));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new AppError(500, "TEMP_FILE_ERROR", "Invalid temporary file destination");
  }

  try {
    await fs.writeFile(tempFilePath, buffer, { mode: 0o600 });
    const text = await ocrEngine(tempFilePath);
    return text.replace(/\r\n/g, "\n").trim();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      422,
      "OCR_EXTRACTION_FAILED",
      "Could not extract text from the uploaded screenshot. Try pasting the text manually.",
    );
  } finally {
    await fs.rm(tempFilePath, { force: true }).catch(() => undefined);
  }
}
