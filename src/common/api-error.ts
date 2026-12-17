export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    readonly retryAfterSeconds?: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}
