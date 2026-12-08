import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().positive().default(10),
  GROQ_API_KEY: z.string().optional().or(z.literal('')),
  GROQ_MODEL: z.string().min(1).default('llama-3.1-8b-instant'),
  GEMINI_API_KEY: z.string().optional().or(z.literal('')),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  GEMINI_OCR_ENABLED: z.stringbool().default(true),
  AI_FEATURES_ENABLED: z.stringbool().default(true),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().default(5),
  UPLOADS_ENABLED: z.stringbool().default(true),
  ALLOWED_UPLOAD_TYPES: z.string().default('png,jpg,jpeg,pdf,csv'),
  CLIENT_URL: z.string().url(),
  SENTRY_DSN: z.string().url().optional().or(z.literal('')),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(20),
  AI_MONTHLY_LIMIT: z.coerce.number().int().positive().default(300),
  LOG_LEVEL: z.string().default('info'),
  SERVER_URL: z.string().url().default('http://localhost:5000'),
  INTEGRATION_ENCRYPTION_KEY: z.string().min(32).optional().or(z.literal('')),
  YNAB_CLIENT_ID: z.string().optional().or(z.literal('')),
  YNAB_CLIENT_SECRET: z.string().optional().or(z.literal('')),
  BASIQ_SANDBOX_ENABLED: z.stringbool().default(false),
  BASIQ_SANDBOX_API_KEY: z.string().optional(),
  BASIQ_SANDBOX_OWNER_ID: z.string().uuid().optional().or(z.literal('')),
  BASIQ_SANDBOX_USER_ID: z.string().regex(/^[a-zA-Z0-9-]+$/).optional().or(z.literal('')),
  BASIQ_SANDBOX_ACCOUNT_ID: z.string().regex(/^[a-zA-Z0-9-]+$/).optional().or(z.literal('')),
  YNAB_REDIRECT_URI: z.string().url().optional().or(z.literal('')),
  CURRENCY_API_URL: z.string().url().default('https://api.frankfurter.app'),
  HOLIDAY_API_URL: z.string().url().default('https://date.nager.at/api/v3'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
