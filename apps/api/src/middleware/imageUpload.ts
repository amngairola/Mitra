import multer from "multer";
import { AppError } from "../utils/appError.js";

const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // 5 MB max

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

const ALLOWED_IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];

export const screenshotUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SCREENSHOT_BYTES,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    const lowerName = file.originalname.toLowerCase();
    const hasValidExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasValidMime = ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase());

    if (!hasValidMime || !hasValidExt) {
      callback(
        new AppError(
          400,
          "INVALID_IMAGE_TYPE",
          "Only PNG, JPG, and WEBP screenshot images are allowed",
        ),
      );
      return;
    }
    callback(null, true);
  },
});
