import { z } from 'zod';
import { day, sydneyDay, MAX_FORECAST_DAYS } from '../services/scheduleService.js';

const centPrecision = (value) => /^-?\d+(\.\d{1,2})?$/.test(String(value));
const money = z.coerce.number().finite().nonnegative().max(100000000).refine(centPrecision, 'Use at most two decimal places');
const positiveMoney = money.positive();
const uuid = z.string().uuid();

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(8).max(128).regex(/[A-Za-z]/, 'Password must include a letter').regex(/\d/, 'Password must include a number'),
}).strict();

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(1).max(128),
}).strict();

export const accountUpdateSchema = z.object({
  name: registerSchema.shape.name.optional(),
  email: registerSchema.shape.email.optional(),
  currentPassword: z.string().max(128).optional(),
  newPassword: registerSchema.shape.password.optional(),
}).strict().refine(data => data.name || data.email || data.newPassword, 'Provide an account change');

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
  occurredAt: z.coerce.date().optional(),
  description: z.string().trim().max(500).optional().nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
}).strict();
export const transactionUpdateSchema = transactionCreateSchema.partial().refine((data) => Object.keys(data).length > 0, 'Provide at least one transaction change');

export const protectedCostCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  amount: positiveMoney,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('AUD'),
  category: z.enum(['HOUSING', 'GROCERIES', 'TRANSPORT', 'UTILITIES', 'INSURANCE', 'DEBT', 'SUBSCRIPTIONS', 'HEALTH', 'EDUCATION', 'REMITTANCE', 'OTHER_ESSENTIAL']),
  classification: z.enum(['FIXED', 'ADJUSTABLE_ESSENTIAL', 'OPTIONAL']).default('FIXED'),
  frequency: z.enum(['ONE_TIME', 'WEEKLY', 'FORTNIGHTLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).default('ONE_TIME'),
  nextDueDate: z.coerce.date(),
  enabled: z.boolean().default(true),
}).strict();
// PATCH must not apply create-time defaults to omitted fields (Zod 4 does so even
// inside optional properties). A pause must not reset recurrence or currency.
export const protectedCostUpdateSchema = protectedCostCreateSchema.extend({
  currency: protectedCostCreateSchema.shape.currency.removeDefault(),
  classification: protectedCostCreateSchema.shape.classification.removeDefault(),
  frequency: protectedCostCreateSchema.shape.frequency.removeDefault(),
  enabled: protectedCostCreateSchema.shape.enabled.removeDefault(),
}).partial().refine((data) => Object.keys(data).length > 0, 'Provide at least one protected-cost change');

export const paydayConfigurationSchema = z.object({
  currentBalance: z.coerce.number().finite().min(-100000000).max(100000000).refine(centPrecision, 'Use at most two decimal places'),
  nextPayday: z.coerce.date().refine((date) => {
    const days = (day(date) - sydneyDay(new Date())) / 86400000;
    return days >= 0 && days <= MAX_FORECAST_DAYS;
  }, 'Choose a payday from today through the next 366 days'),
  paydayConfirmed: z.boolean(),
  expectedIncome: money.default(0),
  incomeFrequency: z.enum(['WEEKLY', 'FORTNIGHTLY', 'MONTHLY']),
  safetyBuffer: money.default(0),
  holidayPaydayRule: z.enum(['PREVIOUS_BUSINESS_DAY', 'NEXT_BUSINESS_DAY', 'SAME_DATE', 'MANUAL']).optional().nullable(),
  balanceReviewed: z.boolean().optional(),
  incomeVaries: z.boolean().optional(),
}).strict();

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Choose a valid calendar date').transform(value => new Date(`${value}T00:00:00Z`));
const pastCalendarDate = calendarDate.refine(value => value <= sydneyDay(), 'Date must not be in the future');

export const paydaySuggestionSchema = z.object({
  lastPayday: pastCalendarDate,
  incomeFrequency: paydayConfigurationSchema.shape.incomeFrequency,
  holidayPaydayRule: z.enum(['PREVIOUS_BUSINESS_DAY', 'NEXT_BUSINESS_DAY', 'SAME_DATE']).default('NEXT_BUSINESS_DAY'),
}).strict();

export const onboardingSchema = paydayConfigurationSchema.omit({ balanceReviewed: true }).extend({
  paydayConfirmed: z.literal(true),
  lastPayday: pastCalendarDate,
  incomeVaries: z.boolean(),
  noEssentialsConfirmed: z.boolean().default(false),
  bills: z.array(protectedCostCreateSchema.extend({ currency: z.literal('AUD').default('AUD') })).max(20),
}).refine(data => day(data.nextPayday) > data.lastPayday, 'Next payday must follow your last payday')
  .refine(data => !data.noEssentialsConfirmed || data.bills.length === 0, 'Choose bills or confirm you have none');

export const noEssentialsSchema = z.object({ confirmed: z.boolean() }).strict();

export const paydayCheckinSchema = z.object({
  currentBalance: paydayConfigurationSchema.shape.currentBalance,
  actualIncome: money,
  receivedDate: pastCalendarDate,
  nextPayday: paydayConfigurationSchema.shape.nextPayday.refine(value => day(value) > sydneyDay(), 'Next payday must be after today'),
  paydayConfirmed: z.literal(true),
  planRevision: z.string().datetime(),
}).strict().refine(data => day(data.nextPayday) > data.receivedDate, 'Next payday must follow the received date');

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
