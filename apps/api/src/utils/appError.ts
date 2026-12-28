/**
 * Application-specific HTTP error with a machine-readable code.
 * Throwing or passing this to next() triggers a structured JSON response
 * in the centralized errorHandler middleware.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    options?: { requestId?: string },
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = options?.requestId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
