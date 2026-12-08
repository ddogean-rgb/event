/** Error carrying an HTTP status for the /api/actions dispatch. */
export class ApiError extends Error {
  status: number;
  extra?: Record<string, unknown>;

  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const badRequest = (message: string) => new ApiError(400, message);
export const unauthorized = (message = "Faça login para continuar.") =>
  new ApiError(401, message);
export const forbidden = (message: string) => new ApiError(403, message);
export const notFound = (message: string) => new ApiError(404, message);
export const rateLimited = (message: string, extra?: Record<string, unknown>) =>
  new ApiError(429, message, extra);
