import { z } from 'zod';

const money = z.coerce.number().finite().nonnegative().max(100000000);
const positiveMoney = money.positive();
const uuid = z.string().uuid();

const newPassword = z.string().min(8).max(72)
  .regex(/[A-Za-z]/, 'Password must include a letter')
  .regex(/\d/, 'Password must include a number')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use a password of at most 72 bytes');
const email = z.string().trim().toLowerCase().email().max(320);
const currentPassword = z.string().max(128).optional();

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: email.optional(),
  newPassword: newPassword.optional(),
  currentPassword,
}).strict().refine((value) => Boolean(value.name || value.email || value.newPassword), 'Provide an account update');

export const requestResetSchema = z.object({ email }).strict();
export const actionTokenSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const resetPasswordSchema = actionTokenSchema.extend({ password: newPassword });

const isTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
export const preferencesSchema = z.object({
  currency: z.enum(['AUD', 'USD', 'NZD']),
  paydayCadence: z.enum(['weekly', 'fortnightly', 'monthly']),
  defaultPayday: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
  weekStart: z.enum(['Monday', 'Sunday']),
  timezone: z.string().min(1).max(80).refine(isTimezone, 'Choose a valid time zone'),
  lowSafeAlert: z.boolean(),
  recoveryAlert: z.boolean(),
  paydayReminder: z.boolean(),
  billDueReminder: z.boolean(),
  dataOutdatedReminder: z.boolean(),
  allowAiFinancialSummary: z.boolean(),
  includeUploadedDocumentsInAi: z.literal(false),
  currentPassword,
}).partial().strict().refine((values) => Object.keys(values).some((key) => key !== 'currentPassword'));

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email,
  password: newPassword,
}).strict();

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
}).strict();

export const passwordSchema = z.object({ password: z.string().min(1).max(128) }).strict();
export const idParamsSchema = z.object({ id: uuid });
export const messageSchema = z.object({ message: z.string().trim().min(1).max(4000), chatId: uuid.optional().nullable() }).strict();

export const budgetCreateSchema = z.object({
  category: z.string().trim().min(1).max(80),
  limit: positiveMoney,
  month: z.coerce.date(),
  color: z.string().trim().max(20).optional().nullable(),
}).strict();
export const budgetUpdateSchema = budgetCreateSchema.pick({ limit: true, color: true }).partial().refine((data) => Object.keys(data).length > 0);

export const transactionCreateSchema = z.object({
  merchant: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(80),
  amount: positiveMoney,
  type: z.enum(['income', 'expense', 'saving']),
  occurredAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).pipe(z.coerce.date()).optional(),
  description: z.string().trim().max(500).optional().nullable(),
}).strict();

export const goalCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  target: positiveMoney,
  current: money.default(0),
  monthly: money.optional().nullable(),
  deadline: z.coerce.date().optional().nullable(),
}).strict();
export const goalUpdateSchema = goalCreateSchema.partial().refine((data) => Object.keys(data).length > 0);

export const debtCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  balance: positiveMoney,
  rate: z.coerce.number().finite().min(0).max(100),
  minimum: positiveMoney,
}).strict();
export const debtUpdateSchema = debtCreateSchema.partial().refine((data) => Object.keys(data).length > 0);
