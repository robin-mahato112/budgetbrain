import { addDays } from '../../server/services/calendar.js';

// Six fictional weeks for the interactive demo. The 42 amounts from $9.50 to
// $50.50 average $30, shuffled deterministically with a step coprime to 42.
export function sampleHistory(today) {
  const merchants = ['Demo café', 'Sample cinema', 'Fictional diner'];
  return Array.from({ length: 42 }, (_, i) => ({
    type: 'EXPENSE', source: 'demo_sample', occurredAt: addDays(today, i - 42),
    merchant: merchants[i % 3], category: i % 3 === 1 ? 'Entertainment' : 'Dining',
    amount: 9.50 + (i * 13) % 42,
  }));
}
