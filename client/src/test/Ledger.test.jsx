import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Transactions from '../pages/Transactions';
import { budgetService } from '../services/budgetService';

const entry = {
  id: 'tx', merchant: 'Bakery', category: 'Mixed / Needs Review', amount: -10,
  type: 'expense', day: '2026-01-01', date: '1 Jan', source: 'quick_add',
};
const finance = {
  transactions: [entry],
  insights: { forecast: { today: '2026-01-02' } },
  refreshTransactions: vi.fn(),
  importTransactions: vi.fn(),
};
vi.mock('../hooks/useFinance', () => ({ useFinance: () => finance }));
vi.mock('../services/budgetService', () => ({
  budgetService: {
    createTransaction: vi.fn(), updateTransaction: vi.fn(), deleteTransaction: vi.fn(), getTransactions: vi.fn(),
  },
}));

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('transaction ledger', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    finance.transactions = [entry];
  });

  it('adds a real payment with the correct type and reloads calculated totals', async () => {
    render(<Transactions />);
    click('Add transaction');
    change('Merchant or description', 'Weekend job');
    change('Type', 'income');
    change('Amount', '180.25');
    click('Save transaction');
    await screen.findByText('Transaction saved.');
    expect(budgetService.createTransaction).toHaveBeenCalledWith({
      merchant: 'Weekend job', category: 'Income', type: 'income', amount: 180.25, description: null,
    });
    expect(finance.refreshTransactions).toHaveBeenCalledOnce();
  });

  it('permits correction of an unclear category without modifying its date', async () => {
    render(<Transactions />);
    expect(screen.getByText('Quick Add')).toBeInTheDocument();
    expect(screen.getByText('Needs Review')).toBeInTheDocument();
    click('Edit Bakery');
    change('Category', 'Dining');
    change('Amount', '10.50');
    click('Save transaction');
    await screen.findByText('Transaction saved.');
    expect(budgetService.updateTransaction).toHaveBeenCalledWith(entry.id, {
      merchant: entry.merchant, category: 'Dining', amount: 10.5, description: null, type: entry.type,
    });
  });

  it('only corrects the category of a linked transaction', async () => {
    finance.transactions = [{ ...entry, source: 'linked_bank' }];
    render(<Transactions />);
    expect(screen.queryByLabelText('Delete Bakery')).not.toBeInTheDocument();
    click('Edit Bakery');
    expect(screen.getByLabelText('Amount')).toBeDisabled();
    change('Category', 'Groceries');
    click('Save transaction');
    await screen.findByText('Transaction saved.');
    expect(budgetService.updateTransaction).toHaveBeenCalledWith(entry.id, { category: 'Groceries' });
  });

  it('confirms deletion and distinguishes a saved change from a failed refresh', async () => {
    finance.refreshTransactions.mockRejectedValue(new Error('network'));
    render(<Transactions />);
    click('Delete Bakery');
    click('Cancel');
    expect(budgetService.deleteTransaction).not.toHaveBeenCalled();
    click('Delete Bakery');
    click('Confirm deletion');
    expect(await screen.findByRole('alert')).toHaveTextContent('change was saved');
    expect(budgetService.deleteTransaction).toHaveBeenCalledWith(entry.id);
  });

  it('limits search to this page and restores recent entries when cleared', async () => {
    budgetService.getTransactions.mockResolvedValue([{ ...entry, id: 'rent', merchant: 'Rent' }]);
    render(<Transactions />);
    change('Search transactions', 'rent');
    click('Search');
    await screen.findByText('Rent');
    expect(screen.queryByText('Bakery')).not.toBeInTheDocument();
    expect(budgetService.getTransactions).toHaveBeenCalledWith(51, 'rent', 0);
    expect(finance.refreshTransactions).not.toHaveBeenCalled();
    click('Clear search');
    expect(screen.getByText('Bakery')).toBeInTheDocument();
  });

  it('shows a new page independent of the dashboard', async () => {
    finance.transactions = Array.from({ length: 51 }, (_, i) => ({ ...entry, id: String(i), merchant: 'Row ' + i }));
    budgetService.getTransactions.mockResolvedValue(finance.transactions.slice(50));
    render(<Transactions />);
    click('Next');
    await screen.findByText('Page 2');
    expect(within(screen.getByRole('table')).getByText('Row 50')).toBeInTheDocument();
    expect(budgetService.getTransactions).toHaveBeenCalledWith(51, '', 50);
  });

  it('reports skipped duplicates and clears the selected file', async () => {
    finance.importTransactions.mockResolvedValue({ ok: true, imported: 0, skipped: 2 });
    render(<Transactions />);
    const file = new File(['date,description,amount,type\n2026-01-01,Bakery,10,expense'], 'test.csv');
    fireEvent.change(screen.getByLabelText('Choose a CSV file', { exact: false }), { target: { files: [file] } });
    await screen.findByText('test.csv');
    click('Import CSV');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Skipped 2 duplicates'));
    expect(screen.getByRole('button', { name: 'Import CSV' })).toBeDisabled();
  });
});
