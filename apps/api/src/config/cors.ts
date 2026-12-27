import type { CorsOptions } from "cors";
import { env } from "./env.js";
import { AppError } from "../utils/appError.js";

/**
 * Allows browser requests only from origins explicitly listed in CORS_ORIGIN.
 * Requests with no Origin header (e.g. curl, server-to-server) are permitted.
 */
export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new AppError(403, "CORS_ORIGIN_DENIED", `Origin ${origin} is not allowed by CORS`));
  },
  credentials: true,
};
