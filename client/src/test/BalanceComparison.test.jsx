import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BalanceComparison from '../components/dashboard/BalanceComparison';

const service = vi.hoisted(() => ({ sources: vi.fn(), preview: vi.fn(), confirm: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('../services/balanceComparisonService', () => ({ balanceComparisonService: service }));
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ refreshTransactions: refresh }) }));
const fixture = { source: 'sample', revision: 'fixture', manualCents: 100001, sourceCents: 94028, differenceCents: -5973, observedAt: '2026-12-07T08:19:00Z' };
const show = () => render(<MemoryRouter><BalanceComparison /></MemoryRouter>);

describe('balance comparison', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.sources.mockResolvedValue({ basiqSandbox: false });
    service.preview.mockResolvedValue(fixture);
    service.confirm.mockResolvedValue({ balanceCents: 94028 });
  });
  it('previews and keeps a sample, then applies only on explicit confirmation', async () => {
    show();
    const compare = screen.getByRole('button', { name: 'Compare sample balance' });
    fireEvent.click(compare);
    expect(await screen.findByText('-$59.73')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my plan' }));
    expect(service.confirm).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(compare);
    fireEvent.click(await screen.findByRole('button', { name: 'Use $940.28 in my plan' }));
    expect(await screen.findByText(/Your plan balance is now/)).toBeInTheDocument();
    expect(service.confirm).toHaveBeenCalledWith(fixture);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('shows a configured test source and requires a fresh preview after conflict', async () => {
    service.sources.mockResolvedValue({ basiqSandbox: true });
    service.preview.mockResolvedValue({ ...fixture, source: 'basiq-sandbox' });
    service.confirm.mockRejectedValue({ response: { data: { message: 'Compare balances again.' } } });
    show();
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'basiq-sandbox' } });
    fireEvent.click(screen.getByRole('button', { name: 'Compare sandbox balance' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use $940.28 in my plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Compare balances again.');
    expect(screen.queryByRole('button', { name: 'Use $940.28 in my plan' })).not.toBeInTheDocument();
    expect(service.preview).toHaveBeenCalledWith('basiq-sandbox');
    expect(refresh).not.toHaveBeenCalled();
  });
});
