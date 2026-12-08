import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanReview from '../components/dashboard/PlanReview';
import Onboarding from '../pages/Onboarding';
import PaydayCheckin from '../pages/PaydayCheckin';
import { suggestedBuffer } from '../utils/payday';

const mocks = vi.hoisted(() => ({ state: null, refresh: vi.fn(), save: vi.fn() }));
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ financialState: mocks.state, loading: false, refreshTransactions: mocks.refresh }) }));
vi.mock('../services/budgetService', () => ({ budgetService: { confirmPayday: mocks.save } }));
beforeEach(() => { vi.clearAllMocks(); mocks.refresh.mockResolvedValue(); mocks.save.mockResolvedValue({ saved: true }); });
const show = component => render(<MemoryRouter>{component}</MemoryRouter>);

describe('payday lifecycle UI', () => {
  it('suggests a buffer using integer cents and rounds down', () => {
    expect(suggestedBuffer('784.65')).toBe('78.46');
    expect(suggestedBuffer('0.09')).toBe('0.00');
    expect(suggestedBuffer('invalid')).toBe('0.00');
  });
  it('warns about a stale snapshot independently of transaction freshness', () => {
    mocks.state = { balanceSource: 'MANUAL', nextPayday: '2026-10-16', daysUntilPayday: 7, balanceFreshness: { stale: true, ageDays: 6 } };
    show(<PlanReview />);
    expect(screen.getByText(/last updated 6 days ago/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Update balance' })).toHaveAttribute('href', '/payday-setup');
  });
  it('offers a check-in near payday without claiming pay has arrived', () => {
    mocks.state = { balanceSource: 'MANUAL', nextPayday: '2026-10-09', daysUntilPayday: 0, balanceFreshness: { stale: false } };
    show(<PlanReview />);
    expect(screen.getByText('Payday arrived?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check in' })).toHaveAttribute('href', '/payday-check-in');
  });
  it('does not let guided setup overwrite an existing manual plan', () => {
    mocks.state = { balanceSource: 'MANUAL', nextPayday: '2026-10-16' };
    show(<Onboarding />);
    expect(screen.getByText('Your plan is already started')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
  });
  it('shows a saved check-in even when refreshing fails, preventing duplicate submission', async () => {
    mocks.state = { nextPayday: '2026-10-09', planRevision: '2026-10-09T00:00:00.000Z', incomeVaries: true };
    mocks.refresh.mockRejectedValue(new Error('Offline'));
    show(<PaydayCheckin />);
    fireEvent.change(screen.getByLabelText('Actual pay received'), { target: { value: '612.37' } });
    fireEvent.change(screen.getByLabelText('Balance after pay arrived'), { target: { value: '903.28' } });
    fireEvent.change(screen.getByLabelText('Confirmed next payday'), { target: { value: '2026-10-16' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Confirm pay received' }).closest('form'));
    await waitFor(() => expect(screen.getByText('New cycle confirmed')).toBeInTheDocument());
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ currentBalance: 903.28, actualIncome: 612.37, planRevision: mocks.state.planRevision }));
    expect(screen.queryByRole('button', { name: 'Confirm pay received' })).not.toBeInTheDocument();
  });
});
