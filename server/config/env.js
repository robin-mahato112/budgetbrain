import 'dotenv/config';
import { z } from 'zod';

const flag = z.stringbool().default(true);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().regex(/^[1-9]\d{0,5}[smhd]$/).default('15m'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  GROQ_API_KEY: z.string().optional().or(z.literal('')),
  GROQ_MODEL: z.string().min(1).default('llama-3.1-8b-instant'),
  BASIQ_API_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.union([z.email(), z.literal('')]).optional(),
  OCR_ENABLED: flag,
  AI_FEATURES_ENABLED: flag,
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().max(20).default(5),
  UPLOADS_ENABLED: flag,
  ALLOWED_UPLOAD_TYPES: z.string().default('png,jpg,jpeg,pdf,txt'),
  CLIENT_URL: z.string().url(),
  SENTRY_DSN: z.string().url().optional().or(z.literal('')),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(20),
  AI_MONTHLY_LIMIT: z.coerce.number().int().positive().default(300),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse({ ...process.env, OCR_ENABLED: process.env.OCR_ENABLED ?? process.env.GEMINI_OCR_ENABLED });
if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
