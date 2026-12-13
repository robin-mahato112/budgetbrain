import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildForecast } from '../../../server/services/forecast.js';
import { projectRunway } from '../../../server/services/runway.js';
import { evaluatePurchase } from '../../../server/services/purchase.js';
import { answerBudget, explainPurchase, explainSafe, formatter } from '../local/answers';
import localApi from '../local/api';
import { lock, startSample } from '../local/session';
import { budgetService } from '../services/budgetService';
import { chatService } from '../services/chatService';
import MoneyModePanel from '../components/dashboard/MoneyModePanel';
import Coach from '../pages/Coach';

let insights;
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ insights }) }));
vi.mock('../services/budgetService', () => ({ budgetService: { checkAffordability: vi.fn() } }));
vi.mock('../services/chatService', () => ({ chatService: { explainSafeToSpend: vi.fn(), explainPurchase: vi.fn() } }));

const now = new Date('2026-02-23T01:00:00Z');
const schedule = (name, amount, date, essential) => ({ id: name, name, type: 'expense', amount, frequency: 'one-time', date, essential });
const shift = (name, hourlyRate, date, changes = {}) => ({ id: name, name, date, hourlyRate, hours: 2, confirmed: true, ...changes });
const shifts = [
  shift('Bakery', 40, '2026-02-24'), shift('Office', 25, '2026-02-26'),
  shift('Cancelled', 300, '2026-02-23', { cancelled: true }),
  shift('Standby', 100, '2026-02-25', { confirmed: false }),
  shift('Late', 500, '2026-02-28'),
];

function budget(currency = 'AUD', work = shifts, balance = 300) {
  const preferences = { currency, allowAiFinancialSummary: false };
  return {
    ...buildForecast([], {
      now, preferences,
      plan: { balance, balanceAt: now, nextPayday: '2026-02-28', confidence: 'confirmed', payAmount: 500, frequency: 'fortnightly' },
      schedules: [
        schedule('Rent', 200, '2026-02-24', true), schedule('Stream', 40, '2026-02-26', false),
        schedule('Electricity', 100, '2026-02-27', true),
      ],
      shifts: work,
    }),
    pace: { daily: 10 }, preferences, monthlyIncome: 430, monthlyExpenses: 100, netSavings: 330,
    topSpendingCategory: { category: 'Dining', amount: 60, share: 60 },
  };
}

const click = name => fireEvent.click(screen.getByRole('button', { name }));
const result = () => screen.getByRole('status');
function ask(text) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Ask a budget question' }), { target: { value: text } });
  click('Ask question');
  return result();
}

describe('On-device budget coach', () => {
  beforeEach(() => {
    insights = budget();
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request'); }));
  });
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    lock();
  });

  it('distinguishes planned extras from the dashboard amount and previews one price or cap without writes', () => {
    const before = JSON.stringify(insights);
    render(<Coach />);
    expect(result()).toHaveTextContent('$40 left at payday');
    expect(ask('Why?')).toHaveTextContent(/\$300 now.*\$130.*\$300.*\$30.*\$100 before optional/);
    expect(ask('Can I afford a $650 phone?')).toHaveTextContent(/\$610 short.*\$650 purchase.*\$350 on 23 Feb/);
    expect(ask('What if I spend $20 a day?')).toHaveTextContent(/\$10 short.*\$20 per day/);
    click('How much per day?');
    expect(result()).toHaveTextContent('$18 per day');
    expect(ask('How much can I spend today?')).toHaveTextContent('$40 for a purchase today');
    click('What bills are due?');
    expect(result()).toHaveTextContent(/Rent.*\$200.*24 Feb.*Stream.*Electricity/);
    click('Where did I spend the most?');
    expect(result()).toHaveTextContent(/Dining.*\$60.*60%.*\$100/);
    expect(JSON.stringify(insights)).toBe(before);
    expect(budgetService.checkAffordability).not.toHaveBeenCalled();
  });

  it('only offers valid shifts and recalculates when the selected pay or account data changes', () => {
    const { rerender } = render(<Coach />);
    click('What if I miss a shift?');
    expect(result()).toHaveTextContent('Which shift');
    const select = screen.getByRole('combobox', { name: 'Shift to leave out' });
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.queryByRole('option', { name: /Cancelled|Standby|Late/ })).toBeNull();
    fireEvent.change(select, { target: { value: 'Bakery' } });
    expect(result()).toHaveTextContent(/\$40 short.*\$80 from Bakery/);
    fireEvent.change(select, { target: { value: 'Office' } });
    expect(result()).toHaveTextContent(/\$10 short.*\$50 from Office/);
    insights = budget('AUD', shifts.slice(1));
    rerender(<Coach />);
    expect(result()).toHaveTextContent(/\$90 short.*Office/);
    insights = budget('AUD', shifts.slice(2));
    rerender(<Coach />);
    expect(result()).toHaveTextContent('No confirmed shifts');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('keeps setup and monthly questions usable without a forecast or transactions', () => {
    insights = { ...buildForecast([], { now }), monthlyIncome: 0, monthlyExpenses: 0 };
    render(<Coach />);
    expect(result()).toHaveTextContent('No income or expenses recorded');
    expect(ask('Where did I spend the most?')).toHaveTextContent('No expenses recorded');
    expect(ask('Can I afford $100?')).toHaveTextContent('Finish payday setup');
    expect(screen.getByRole('link', { name: 'Set balance and payday' })).toHaveAttribute('href', '/payday-setup');
  });

  it('handles weekday patterns, zero caps, overspending and irreducible shortfalls', () => {
    insights.pace = { daily: 10, model: 'weekday', nextSeven: [0, 30, 15, 20, 35, 20, 20] };
    const { rerender } = render(<Coach />);
    expect(result()).toHaveTextContent('$10 short');
    click('How can I recover?');
    expect(result()).toHaveTextContent('$18 per day');
    expect(ask('What if I spend $0 per day?')).toHaveTextContent('$90 left');
    insights = budget('AUD', shifts, 150);
    rerender(<Coach />);
    expect(ask('How can I recover?')).toHaveTextContent(/\$50 short on essentials.*24 Feb.*Rent/);
    expect(explainPurchase(insights, 25).explanation).toMatch(/\$50 short.*\$75 shortfall/);
  });

  it('uses the account currency, accepts cents and declines relative or ambiguous numbers', () => {
    for (const currency of ['NZD', 'USD', 'EUR']) {
      const data = budget(currency);
      const run = projectRunway(data, { pace: data.pace });
      const money = formatter(data);
      const answer = answerBudget('Can I afford ' + money(25.56) + '?', data, run);
      expect(answer.title).toContain(money(14.44));
      expect(explainSafe(data).explanation).toContain(money(100));
      expect(explainPurchase(data, 110).explanation).toContain(money(10));
    }
    render(<Coach />);
    for (const text of ['Can I afford $20 and $25?', 'What if I spend $2 less?', 'Spend -$2',
      'Can I afford USD 20?', 'Can I afford $1.234?', 'How about a 10k phone?', 'What if I work 3 hours?',
      'What if my shift is cancelled and I spend $20?', 'What is the weather?', 'Can I afford £20?']) {
      expect(ask(text)).toHaveTextContent('Try one short question');
    }
  });

  it('runs both device API explanations on actual sample data and rejects purchases after a budget change', async () => {
    startSample();
    const check = await localApi.post('/api/finance/affordability', { amount: 650 });
    const request = { amount: 650, revision: check.data.revision };
    const safe = await localApi.post('/api/ai/explain-safe-to-spend');
    const purchase = await localApi.post('/api/ai/explain-purchase', request);
    expect(safe.data.explanation).toMatch(/\$280 before optional/);
    expect(purchase.data.explanation).toMatch(/\$370 shortfall.*\$40 in optional.*\$150 in estimated.*\$560/);
    expect(purchase.data.usage).toBeNull();
    await localApi.patch('/api/auth/preferences', { currency: 'NZD' });
    await expect(localApi.post('/api/ai/explain-purchase', request)).rejects.toThrow(/budget changed/);
  });

  it('uses client-side navigation for plan review', () => {
    render(<MemoryRouter initialEntries={['/coach']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="/coach" element={<Coach/>}/><Route path="/planner" element={<p>Schedule opened</p>}/></Routes>
    </MemoryRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'Review the schedule' }));
    expect(screen.getByText('Schedule opened')).toBeInTheDocument();
  });

  it('enables local explanations without provider consent and clears stale purchase explanations', async () => {
    vi.stubEnv('VITE_BROWSER_APP', 'true');
    // The browser build resolves chatService's transport to local/api.js.
    chatService.explainSafeToSpend.mockResolvedValue(explainSafe(insights));
    chatService.explainPurchase.mockImplementation(amount => Promise.resolve(explainPurchase(insights, amount)));
    budgetService.checkAffordability.mockResolvedValue({
      ...evaluatePurchase(insights, { amount: 170 }), revision: 'A', safeToSpendBefore: 100, shortfallBefore: 0,
    });
    render(<MoneyModePanel />);
    click('Explain this');
    await screen.findByText(/That leaves \$100 before optional costs/);
    fireEvent.change(screen.getByLabelText('Purchase amount'), { target: { value: '170' } });
    click('Check purchase');
    fireEvent.click(await screen.findByRole('button', { name: 'Explain this purchase' }));
    await screen.findByText(/Spending \$170 today would leave a \$70 shortfall/);
    expect(screen.queryByText('Review AI settings')).toBeNull();
    expect(chatService.explainPurchase).toHaveBeenCalledWith(170, 'A');
    expect(chatService.explainSafeToSpend).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/Calculated on this device/)).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Purchase amount'), { target: { value: '10' } });
    expect(screen.queryByText(/Spending \$170 today/)).toBeNull();
  });
});
