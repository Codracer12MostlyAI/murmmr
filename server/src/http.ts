import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, code?: string, extra?: Record<string, unknown>) => new HttpError(400, msg, code, extra);
export const forbidden = (msg = 'You do not have permission to do that', code?: string, extra?: Record<string, unknown>) =>
  new HttpError(403, msg, code, extra);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest(`${issue.path.join('.') || 'input'}: ${issue.message}`, 'VALIDATION');
  }
  return result.data;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input', code: 'VALIDATION' });
    return;
  }
  const anyErr = err as { code?: string; status?: number; type?: string };
  if (anyErr?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request too large' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
}
