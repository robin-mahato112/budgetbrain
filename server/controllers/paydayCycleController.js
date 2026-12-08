import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { nextScheduledPayday, checkinChanges } from '../services/paydayCycleService.js';
import { forecastPayday, holidaysFor } from '../services/holidayService.js';
import { withLockedPlan } from '../lib/withLockedPlan.js';

async function setNoEssentials(tx, userId, confirmed) {
  const where = confirmed ? {
    id: userId,
    protectedCosts: { none: { enabled: true, classification: { not: 'OPTIONAL' } } },
    recurringPatterns: { none: { protectionStatus: 'PROTECTED' } },
    debts: { none: { minimumPayment: { gt: 0 } } },
  } : { id: userId };
  const updated = await tx.user.updateMany({ where, data: { noEssentialsConfirmed: confirmed } });
  if (updated.count !== 1) throw new AppError(409, 'ESSENTIALS_CONFIGURED', 'Your plan already includes an active essential bill, recurring payment or debt minimum. Review it before confirming.');
}

export async function confirmNoEssentials(req, res) {
  await withLockedPlan(req.user.id, tx => setNoEssentials(tx, req.user.id, req.body.confirmed));
  res.json({ noEssentialsConfirmed: req.body.confirmed });
}

export async function suggestPayday(req, res) {
  const scheduled = nextScheduledPayday(req.body.lastPayday, req.body.incomeFrequency);
  const year = scheduled.getUTCFullYear();
  const calendars = await Promise.all([year - 1, year, year + 1].map(value => holidaysFor('AU', value)));
  const forecast = forecastPayday(scheduled, calendars.flat(), req.body.holidayPaydayRule);
  res.json({ ...forecast, requiresConfirmation: true,
    notice: 'Suggested date only. Holiday data may be unavailable or include holidays outside your state. Confirm your employer’s actual pay date.' });
}

export async function completeOnboarding(req, res) {
  const { bills, lastPayday, noEssentialsConfirmed, ...plan } = req.body;
  await prisma.$transaction(async tx => {
    // An atomic claim prevents retries or two tabs from duplicating bills or overwriting a saved plan.
    const claimed = await tx.user.updateMany({
      where: { id: req.user.id, onboardingCompletedAt: null, currentBalance: null, nextPayday: null },
      data: { ...plan, lastPayday, noEssentialsConfirmed: false, balanceUpdatedAt: new Date(), onboardingCompletedAt: new Date() },
    });
    if (claimed.count !== 1) throw new AppError(409, 'PLAN_ALREADY_EXISTS', 'You already have a plan. Update it in Payday Setup instead.');
    if (noEssentialsConfirmed) await setNoEssentials(tx, req.user.id, true);
    if (bills.length) await tx.protectedCost.createMany({ data: bills.map(bill => ({ ...bill, userId: req.user.id })) });
  });
  res.status(201).json({ saved: true });
}

export async function confirmPaydayCheckin(req, res) {
  await prisma.$transaction(async tx => {
    const user = await tx.user.findUnique({ where: { id: req.user.id } });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    if (user.updatedAt.toISOString() !== req.body.planRevision) throw new AppError(409, 'PLAN_CHANGED', 'Your plan changed. Refresh and review it before confirming.');
    const data = checkinChanges(user, req.body);
    const saved = await tx.user.updateMany({ where: { id: req.user.id, updatedAt: new Date(req.body.planRevision) }, data });
    if (saved.count !== 1) throw new AppError(409, 'PLAN_CHANGED', 'Your plan changed. Refresh and review it before confirming.');
  });
  res.json({ saved: true });
}
