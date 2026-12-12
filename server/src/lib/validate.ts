import { z } from 'zod';
import { ApiError } from './errors';

export function parseInput<Schema extends z.ZodTypeAny>(schema: Schema, data: unknown): z.infer<Schema> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw ApiError.validation(
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export const emailAddress = z
  .string()
  .trim()
  .min(3)
  .max(320)
  .email('Enter a valid email address');

export const idParam = z.string().uuid('Invalid identifier');

export const categorySchema = z.enum(['inbox', 'auth', 'channels', 'github', 'others']);
export const updateKindSchema = z.enum(['social', 'promotions', 'newsletters']);
