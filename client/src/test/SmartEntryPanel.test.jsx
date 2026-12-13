import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import SmartEntryPanel from '../components/dashboard/SmartEntryPanel';

const { service, refreshTransactions } = vi.hoisted(() => ({
  service: {
    getDocumentPreviews: vi.fn(), uploadDocument: vi.fn(), confirmDocument: vi.fn(),
    deleteDocument: vi.fn(), quickAddPreview: vi.fn(),
  },
  refreshTransactions: vi.fn(),
}));
vi.mock('../services/budgetService', () => ({ budgetService: service }));
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ refreshTransactions }) }));

const payslip = {
  id: 'pay', kind: 'payslip', fileName: 'Sample.pdf', createdAt: '2026-07-08',
  extractedData: { employer: 'Cafe', netPay: 500, payDate: '2026-07-07' },
};
const change = (field, value) => fireEvent.change(screen.getByLabelText(field), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  service.getDocumentPreviews.mockResolvedValue([]);
  service.confirmDocument.mockResolvedValue({ saved: 1 });
});

it('preserves the type and edited description of an income preview without losing focus', async () => {
  service.quickAddPreview.mockResolvedValue({
    id: 'quick', kind: 'quick_add',
    extractedData: { items: [{ description: 'Cafe', amount: 500, category: 'Income', occurredAt: '2026-07-07', type: 'income' }] },
  });
  render(<SmartEntryPanel />);
  change('Quick add sentence', 'I got paid $500 from Cafe');
  click('Preview sentence');
  expect(await screen.findByLabelText('Item 1 type')).toHaveValue('income');
  const input = screen.getByLabelText('Item 1 description');
  input.focus();
  change('Item 1 description', 'Coffee shop');
  expect(input).toHaveFocus();
  click('Save confirmed');
  expect(await screen.findByText(/1 confirmed item saved/)).toBeInTheDocument();
  expect(service.confirmDocument).toHaveBeenCalledWith('quick', { items: [expect.objectContaining({
    type: 'income', description: 'Coffee shop', amount: 500,
  })] });
  expect(refreshTransactions).toHaveBeenCalledTimes(1);
});

it('accepts a payslip from setup, allows a corrected net amount and avoids retrying a saved payment', async () => {
  refreshTransactions.mockRejectedValueOnce(new Error('offline'));
  service.uploadDocument.mockResolvedValue(payslip);
  render(<SmartEntryPanel initialKind="payslip" />);
  const file = new File(['example'], 'Sample.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText(/Choose a PNG/), { target: { files: [file] } });
  click('Preview payslip');
  await screen.findByLabelText('Net pay');
  change('Net pay', '525.20');
  click('Save confirmed');
  expect(await screen.findByRole('alert')).toHaveTextContent('Saved successfully');
  expect(screen.queryByText('Save confirmed')).not.toBeInTheDocument();
  expect(service.confirmDocument).toHaveBeenCalledWith('pay', expect.objectContaining({ netPay: '525.20' }));
});

it('resumes and discards a pending preview, including an expired server copy', async () => {
  service.getDocumentPreviews.mockResolvedValue([payslip]);
  service.deleteDocument.mockRejectedValueOnce({ response: { status: 404 } });
  render(<SmartEntryPanel />);
  fireEvent.click(await screen.findByText(/Resume a preview/));
  click(/Sample.pdf/);
  click('Discard');
  await waitFor(() => expect(screen.queryByText(/Resume a preview/)).not.toBeInTheDocument());
  expect(service.deleteDocument).toHaveBeenCalledWith('pay');
  expect(service.confirmDocument).not.toHaveBeenCalled();
});

it('retains an invalid preview so that the user can fix it instead of uploading again', async () => {
  service.getDocumentPreviews.mockResolvedValue([payslip]);
  service.confirmDocument.mockRejectedValueOnce({ response: { data: { message: 'Enter a valid payment date.' } } });
  render(<SmartEntryPanel />);
  fireEvent.click(await screen.findByText(/Resume a preview/));
  click(/Sample.pdf/);
  click('Save confirmed');
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid payment date.');
  expect(screen.getByLabelText('Net pay')).toHaveValue(500);
  expect(refreshTransactions).not.toHaveBeenCalled();
});
