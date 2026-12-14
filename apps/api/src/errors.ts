export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new AppError(404, "not_found", what);
export const forbidden = (msg = "You do not have access to this") => new AppError(403, "forbidden", msg);
export const unauthorized = (msg = "Sign in first") => new AppError(401, "unauthorized", msg);
export const badRequest = (code: string, msg: string, details?: unknown) => new AppError(400, code, msg, details);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);

/** Map PostgreSQL errors the API expects to clean responses. */
export function fromPg(err: unknown): AppError | null {
  const e = err as { code?: string; constraint?: string };
  if (e?.code === "23P01" && e.constraint === "no_double_booking") {
    return conflict("slot_taken", "That time was just taken. Pick another time.");
  }
  return null;
}
