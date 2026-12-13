import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LinkedBank from '../components/dashboard/LinkedBank';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const refreshTransactions = vi.hoisted(() => vi.fn());
vi.mock('../services/api', () => ({ default: api }));
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ refreshTransactions }) }));
const mount = () => render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><LinkedBank /></MemoryRouter>);
const profile = { configured: true, verified: true, started: true, currency: 'AUD', connected: false };

beforeEach(() => vi.resetAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Australian bank connection', () => {
  it('provides an import fallback and never starts consent without configuration', async () => {
    api.get.mockResolvedValue({ data: { configured: false } });
    mount();
    const csv = await screen.findByRole('link', { name: 'import a CSV' });
    expect(csv).toHaveAttribute('href', '/transactions');
    expect(screen.queryByText('Continue to Basiq')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('requires account selection and confirms disconnect before clearing the linked balance', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    api.get.mockResolvedValueOnce({ data: profile })
      .mockResolvedValueOnce({ data: [{ key: 'key', label: 'Everyday', balance: 500 }] });
    api.post.mockResolvedValueOnce({ data: { ...profile, connected: true, balance: 500, syncedAt: new Date(), imported: 1 } });
    api.delete.mockResolvedValueOnce({ status: 204 });
    mount();
    fireEvent.click(await screen.findByText('Find accounts'));
    const select = await screen.findByRole('combobox');
    const sync = screen.getByRole('button', { name: 'Sync bank' });
    expect(sync).toBeDisabled();
    fireEvent.change(select, { target: { value: 'key' } });
    fireEvent.click(sync);
    await screen.findByText('Imported 1 new transaction.');
    expect(api.post).toHaveBeenCalledWith('/api/bank/sync', { accountKey: 'key' }, expect.any(Object));
    expect(refreshTransactions).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Disconnect Basiq'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.delete).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Disconnect Basiq' })).toBeEnabled());
    fireEvent.click(screen.getByText('Disconnect Basiq'));
    await screen.findByText('Disconnected. Linked bank data removed.');
    expect(refreshTransactions).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Continue to Basiq')).toBeInTheDocument();
  });
});
