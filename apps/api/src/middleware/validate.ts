import type { RequestHandler } from "express";
import type { z } from "zod";

interface RequestValidationSchemas {
  body?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  params?: z.ZodTypeAny;
}

/**
 * Express middleware that validates request body, query, and/or params
 * using Zod schemas before the route controller executes.
 *
 * Parsed query/params are stored on res.locals.validated because Express 5
 * exposes req.query as a read-only getter.
 */
export function validateRequest(schemas: RequestValidationSchemas): RequestHandler {
  return (req, res, next) => {
    try {
      const validated: Record<string, unknown> = {};

      if (schemas.body) {
        const parsedBody = schemas.body.parse(req.body);
        req.body = parsedBody;
        validated.body = parsedBody;
      }

      if (schemas.query) {
        validated.query = schemas.query.parse(req.query);
      }

      if (schemas.params) {
        validated.params = schemas.params.parse(req.params);
      }

      res.locals.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
