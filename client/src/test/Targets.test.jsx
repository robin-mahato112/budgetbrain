import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { FinanceContext } from '../context/FinanceContext';
import { targets } from '../local/targets';
import Targets from '../pages/Targets';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const now = new Date('2026-01-31T14:00:00Z');
const call = (state, method, path, body) => targets(state, method, '/api/finance/' + path, body, now);
const data = () => ({ goals: [], debts: [], budgets: [], transactions: [], forecast: { today: '2026-02-01' } });
const goal = { name: 'Holiday', target: 750, current: 40, monthly: 25, deadline: '2027-01-31' };
const debt = { name: 'Car', annualRate: 5.125, minimumPayment: 25, balance: 1400 };

describe('Browser storage for goals and limits', () => {
  it('scopes limits to the local calendar month and rejects conflicting categories', () => {
    const state = data();
    const old = { id: 'old', category: 'Food', limit: 12, month: '2026-01-01' };
    state.budgets.push(old);
    const item = call(state, 'POST', 'budgets', { category: 'Food', limit: 150.53 });
    expect(item.month).toBe('2026-02-01');
    expect(call(state, 'GET', 'budgets')).toEqual([item]);
    expect(() => call(state, 'POST', 'budgets', { category: ' food ', limit: 50 })).toThrow(/already/);
    expect(() => call(state, 'PATCH', 'budgets/old', { limit: 22 })).toThrow(/no longer current/);
    call(state, 'DELETE', 'budgets/' + item.id);
    expect(state.budgets).toEqual([old]);
  });

  it('allows partial changes and paid-off debt without posting a transaction', () => {
    const state = data();
    const a = call(state, 'POST', 'goals', goal);
    const b = call(state, 'POST', 'debts', debt);
    expect(call(state, 'PATCH', 'goals/' + a.id, { current: 110 })).toEqual({ ...a, current: 110 });
    expect(call(state, 'PATCH', 'debts/' + b.id, { balance: 0 })).toEqual({ ...b, balance: 0 });
    call(state, 'DELETE', 'goals/' + a.id);
    call(state, 'DELETE', 'debts/' + b.id);
    expect(state).toEqual(data());
  });

  it('rejects invalid dates, excess precision, extra fields, stale IDs and demo writes', () => {
    const state = data();
    for (const patch of [{ current: 12.345 }, { target: -1 }, { deadline: '2026-02-29' }, { id: 'injected' }]) {
      expect(() => call(state, 'POST', 'goals', { ...goal, ...patch })).toThrow();
    }
    expect(() => call(state, 'PATCH', 'debts/missing', debt)).toThrow();
    expect(() => call(state, 'POST', 'debts', { ...debt, annualRate: 15.1234 })).toThrow();
    expect(state).toEqual(data());
    state.transactions.push({ source: 'demo_balance' });
    expect(() => call(state, 'POST', 'goals', goal)).toThrow(/demo bank/);
    expect(state.goals).toEqual([]);
  });
});

function show(insights) {
  const refreshTransactions = vi.fn();
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <FinanceContext.Provider value={{ insights, refreshTransactions }}><Targets /></FinanceContext.Provider>
  </MemoryRouter>);
  return refreshTransactions;
}
const click = name => fireEvent.click(screen.getByRole('button', { name }));
const fill = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

describe('Goals & limits', () => {
  it('shows current spending, savings and remaining debt, with correct decimal arithmetic', () => {
    show({ ...data(), goals: [{ ...goal, id: 'trip' }], debts: [{ ...debt, id: 'car' }],
      budgets: [{ category: 'Food', limit: 20, id: 'food' }],
      spendingByCategory: [{ category: 'Food', amount: 20.1 }, { category: 'food', amount: 0.2 }],
    });
    expect(screen.getByText('$0.30 over limit')).toBeInTheDocument();
    expect(screen.getByText('$710 to go')).toBeInTheDocument();
    expect(screen.getByText('$1,400 remaining')).toBeInTheDocument();
    expect(screen.getByText(/5.125% annual interest/)).toBeInTheDocument();
  });

  it('submits an expense limit for this month, updates a goal and requires deletion confirmation', async () => {
    const refresh = show({ ...data(), goals: [{ id: 'trip', ...goal }], debts: [{ id: 'car', ...debt }] });
    click('Add limit');
    fill('Expense category', 'Dining');
    fill('Monthly limit', '22.55');
    click('Save limit');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/api/finance/budgets', { category: 'Dining', limit: 22.55, month: '2026-02-01' });
    click('Edit Holiday');
    fill('Saved so far', '250');
    click('Save goal');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(api.patch).toHaveBeenCalledWith('/api/finance/goals/trip', { ...goal, current: 250 });
    click('Delete Car');
    expect(api.delete).not.toHaveBeenCalled();
    click('Confirm deletion');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(3));
    expect(api.delete).toHaveBeenCalledWith('/api/finance/debts/car');
  });

  it('prevents personal edits while viewing bank fixtures', () => {
    show({ ...data(), demoBank: { connected: true } });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/connect-bank');
  });
});
