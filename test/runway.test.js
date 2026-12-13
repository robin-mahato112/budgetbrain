import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PLAN, demoEstimate, simulatePlan } from '../client/demo/payday.js';
import { addDays } from '../server/services/calendar.js';
import { buildForecast } from '../server/services/forecast.js';
import { projectRunway } from '../server/services/runway.js';

const now = new Date('2026-10-03T15:00:00Z'); // 1am in Sydney, before the daylight-saving jump.
const today = '2026-10-04';
const date = offset => addDays(today, offset);
const demo = overrides => simulatePlan({ ...DEFAULT_PLAN, ...overrides }, now);
const inputs = (balance, count, events = []) => ({
  moneyMode: { currentBalance: balance, status: 'watch', nextPayday: date(count) },
  forecast: { today, beforePayday: events },
});
const income = (offset, amount, extra) => ({ date: date(offset), type: 'income', confirmed: true, amount, ...extra });
const bill = (offset, amount, extra) => ({ date: date(offset), type: 'expense', essential: true, amount, ...extra });

test('the demo covers all five days with a $90 purchase limit and $48 daily limit', () => {
  const plan = demo();
  assert.equal(plan.today, today);
  assert.equal(plan.nextPayday, '2026-10-09');
  assert.equal(demoEstimate(now).daily, plan.daily);
  assert.deepEqual(plan.days.map(day => day.closing), [510, 480, 590, 200, 90]);
  assert.equal(plan.days[2].low, 440);
  assert.equal(plan.confirmedIncome, 180);
  assert.equal(plan.maxPurchase, 90);
  assert.equal(plan.safeDaily, 48);
  assert.equal(demo({ daily: 48 }).ending, 0);
  assert.equal(demo({ daily: 48.01 }).gap, 0.05);
  assert.equal(demo({ purchase: 90 }).ending, 0);
  assert.equal(demo({ purchase: 90.01 }).gap, 0.01);
  assert.equal(demo({ purchase: 100 }).recovery.withoutPurchaseGap, 0);
});

test('losing the shift reveals both the first shortfall and the largest shortfall', () => {
  const plan = demo({ cancelled: true });
  assert.equal(plan.confirmedIncome, 0);
  assert.deepEqual(plan.shifts, []);
  assert.equal(plan.gap, 90);
  assert.deepEqual(plan.firstShortfall, { date: date(4), gap: 60, cause: 'Utilities' });
  assert.equal(plan.safeDaily, 12);
  assert.equal(plan.recovery.withoutOptionalGap, 50);
  assert.equal(plan.recovery.essentialGap, 0);
  const paused = demo({ cancelled: true, paused: true });
  assert.equal(paused.gap, 50);
  assert.equal(paused.safeDaily, 20);
  assert.equal(demo({ cancelled: true, paused: true, daily: 20 }).covered, true);
  assert.equal(demo({ shiftDay: DEFAULT_PLAN.payday }).gap, 90);
});

test('a positive closing balance cannot conceal bills due before a same-day shift', () => {
  const plan = demo({ shiftDay: 4 });
  assert.equal(plan.ending, 90);
  assert.equal(plan.covered, false);
  assert.equal(plan.lowest, -60);
  assert.equal(plan.lowestDate, date(4));
  assert.equal(plan.safeDaily, 15);
  assert.equal(plan.maxPurchase, 0);
  assert.equal(demo({ shiftDay: 4, daily: 15 }).lowest, 0);
  assert.equal(demo({ shiftDay: 4, daily: 15.01 }).gap, 0.04);
});

test('only confirmed pre-payday income counts and skipping one shift preserves the others', () => {
  const data = inputs(50, 3, [
    income(-1, 900), income(1, 900, { confirmed: false }), income(1, 900, { cancelled: true, kind: 'shift' }),
    income(3, 900), income(4, 900), income(1, 900, { kind: 'payday' }), bill(3, 900), bill(4, 900),
    income(1, 15.13, { kind: 'shift', id: 'A' }), income(1, 10.17, { kind: 'shift', id: 'B' }),
    income(2, 5.05), bill(-1, 10), bill(2, 20, { essential: false }),
  ]);
  const baseline = projectRunway(data);
  assert.equal(baseline.days[0].closing, 40);
  assert.equal(baseline.confirmedIncome, 30.35);
  assert.equal(baseline.ending, 50.35);
  assert.equal(baseline.optionalTotal, 20);
  const changed = projectRunway(data, { skipShiftId: 'A', pauseOptional: true });
  assert.equal(changed.confirmedIncome, 15.22);
  assert.equal(changed.ending, 55.22);
  assert.deepEqual(changed.shifts.map(shift => shift.id), ['A', 'B']);
  assert.deepEqual(projectRunway(data), baseline);
});

test('a confirmed shift without an ID is counted when no shift was selected to skip', () => {
  const data = inputs(10, 1, [income(0, 40, { kind: 'shift' })]);
  const plan = projectRunway(data);
  assert.equal(plan.confirmedIncome, 40);
  assert.equal(plan.maxPurchase, 10); // Purchases come before deposits.
  assert.equal(plan.safeDaily, 50); // Daily spending comes after deposits.
});

test('recovery isolates unavoidable bills even when a purchase triggers an earlier gap', () => {
  const data = inputs(20, 2, [bill(0, 5, { essential: false }), income(1, 50), bill(1, 30, { name: 'Rent' })]);
  const plan = projectRunway(data, { purchase: 25, daily: 1 });
  assert.deepEqual(plan.firstShortfall, { date: today, gap: 5, cause: 'Purchase' });
  assert.equal(plan.gap, 41);
  assert.deepEqual(plan.recovery, {
    withoutPurchaseGap: 16, withoutOptionalGap: 36, withoutDailyGap: 40,
    essentialGap: 10, essentialDate: date(1), essentialCause: 'Rent',
  });
  const overdrawn = projectRunway(inputs(-0.01, 1, [income(0, 20)]));
  assert.deepEqual(overdrawn.firstShortfall, { date: today, gap: 0.01, cause: 'Starting balance' });
  assert.equal(overdrawn.ending, 19.99);
  assert.equal(overdrawn.safeDaily, 0);
});

test('the full 366-day forecast includes bills beyond the 30-day calendar and excludes payday', () => {
  const data = buildForecast([], {
    now, plan: { balance: 500, balanceAt: now, nextPayday: date(366), payAmount: 1000, confidence: 'confirmed' },
    schedules: [
      { ...bill(8, 1.01), name: 'Weekly cost', frequency: 'weekly' },
      { ...bill(366, 1000), name: 'Due on payday', frequency: 'one-time' },
    ],
  });
  const plan = projectRunway(data, { daily: 1 });
  assert.equal(plan.days.length, 366);
  assert.equal(plan.days.at(-1).date, date(365));
  assert.equal(plan.days.at(-1).expenses, 2.01);
  assert.equal(plan.ending, 81.48); // $500 less 52 weekly bills of $1.01 and 366 allowances of $1.
  assert.equal(plan.maxPurchase, 81.48);
  assert.equal(plan.safeDaily, 1.22);
  assert.equal(plan.confirmedIncome, 0);
});

test('incomplete or invalid plans do not produce a spending allowance', () => {
  const setup = inputs(100, 5);
  setup.moneyMode.status = 'setup';
  for (const data of [null, {}, setup, inputs(null, 4), inputs(10, 0), inputs(10, -1), inputs(10, 367)]) {
    assert.equal(projectRunway(data), null);
  }
});

test('daily and upfront limits match an exhaustive cent-by-cent search for small budgets', () => {
  // Three days with a bill before each deposit. Try every possible amount independently.
  const events = [income(0, 0.24), bill(0, 0.17), income(1, 0.80), bill(1, 0.31), bill(2, 0.29)];
  for (const opening of [10, 24, 25, 45, 80, 105]) {
    const fits = (purchase, daily) => {
      let cash = opening - purchase;
      for (const [due, pay] of [[17, 24], [31, 80], [29, 0]]) {
        cash -= due;
        if (cash < 0) return false;
        cash += pay - daily;
        if (cash < 0) return false;
      }
      return true;
    };
    const maximum = predicate => {
      for (let amount = opening + 104; amount > 0; amount--) if (predicate(amount)) return amount / 100;
      return 0;
    };
    for (const purchase of [0, 3, 22]) for (const daily of [0, 8, 21]) {
      const result = projectRunway(inputs(opening / 100, 3, events), { purchase: purchase / 100, daily: daily / 100 });
      assert.equal(result.covered, fits(purchase, daily));
      assert.equal(result.safeDaily, maximum(amount => fits(purchase, amount)));
      assert.equal(result.maxPurchase, maximum(amount => fits(amount, daily)));
    }
  }
});
