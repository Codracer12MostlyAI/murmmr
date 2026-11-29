import { PrismaClient } from '@prisma/client';
import { isPostgres } from './env.js';

export const prisma = new PrismaClient();

/** Case-insensitive `contains` filter: SQLite LIKE already is, Postgres needs mode. */
export function icontains(value: string) {
  return isPostgres ? { contains: value, mode: 'insensitive' as const } : { contains: value };
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
