import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyInsights } from '../server/services/financialContextService.js';
import { sampleHistory } from '../client/demo/sampleHistory.js';

const today = '2026-12-13';
function forecast({ preferences, balance = 430, cancelled = false, history = sampleHistory(today), shifts } = {}) {
  const now = new Date(today + 'T01:00:00Z');
  return buildMonthlyInsights([], {
    now, preferences, history,
    plan: { balance, balanceAt: now, nextPayday: '2026-12-18', frequency: 'weekly' },
    schedules: [{ id: 'r', name: 'Rent', amount: 360, type: 'expense', date: '2026-12-17', essential: true }],
    shifts: shifts ?? [{ id: 's', name: 'Lunch', hours: 5, hourlyRate: 20, date: '2026-12-15', confirmed: true, cancelled }],
  });
}
const warning = result => result.alerts.find(a => a.id.startsWith('runway'));
test('a conditional shift warning becomes a concrete spending warning when the shift is cancelled', () => {
  const initial = forecast();
  assert.equal(initial.pace.daily, 30);
  assert.equal(warning(initial).id, 'runway-shift');
  assert.match(warning(initial).message, /Lunch.*50\.00 short on 2026-12-17.*reach .*80\.00 before payday/);
  const lost = forecast({ cancelled: true });
  assert.equal(warning(lost).id, 'runway-gap');
  assert.match(warning(lost).message, /30\.00 a day.*50\.00 short.*Rent.*80\.00/);
});
test('honours both preferences and avoids duplicated or unsupported spending alerts', () => {
  assert.equal(warning(forecast({ preferences: { lowSafeAlert: false } })), undefined);
  assert.equal(warning(forecast({ cancelled: true, preferences: { recoveryAlert: false } })), undefined);
  assert.equal(warning(forecast({ history: [] })), undefined);
  assert.equal(warning(forecast({ cancelled: true, balance: 50 })), undefined);
  assert.equal(warning(forecast({ balance: 600 })), undefined);
});
test('conditional alert considers payment timing even if a larger shift arrives later', () => {
  const shifts = [
    { id: 'a', name: 'Early', hours: 5, hourlyRate: 20, date: '2026-12-15', confirmed: true },
    { id: 'b', name: 'Late', hours: 10, hourlyRate: 20, date: '2026-12-17', confirmed: true },
  ];
  assert.match(warning(forecast({ shifts })).message, /Early/);
  assert.equal(warning(forecast({ balance: 540, shifts })), undefined);
});

test('weekday estimates follow payment dates instead of repeating a quiet day all week', () => {
  const rows = sampleHistory(today).map((row, i) => ({
    ...row, merchant: 'Sample ' + i, amount: i % 7 === 2 ? 150 : 10,
  }));
  const result = forecast({ history: rows, cancelled: true, balance: 450 });
  assert.equal(result.pace.model, 'weekday');
  assert.ok(result.pace.daily * 5 < 90);
  const total = result.pace.nextSeven.slice(0, 5).reduce((sum, value) => sum + value, 0);
  assert.ok(total > 90);
  assert.equal(warning(result).id, 'runway-gap');
  assert.ok(warning(result).message.includes(total.toFixed(2)));
});
