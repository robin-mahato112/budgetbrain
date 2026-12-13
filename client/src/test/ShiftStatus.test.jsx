import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ScheduleEditor from '../components/planning/ScheduleEditor';
import { budgetService } from '../services/budgetService';
import api from '../services/api';

let finance;
vi.mock('../hooks/useFinance', () => ({ useFinance: () => finance }));
vi.mock('../services/api', () => ({ default: { patch: vi.fn() } }));

const shift = { id: 'cafeshift', name: 'Cafe', date: '2026-04-04', hours: 6, hourlyRate: 30, multiplier: 1.5, confirmed: true };
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('Shift changes', () => {
  beforeEach(() => {
    finance = {
      insights: { forecast: { today: '2026-04-02' }, shifts: [{ ...shift, cancelled: false }] },
      saveShift: vi.fn().mockResolvedValue({ ok: true }),
      setShiftCancelled: vi.fn().mockResolvedValue({ ok: true }),
      settleShift: vi.fn(), deleteShift: vi.fn(),
    };
  });
  it('sends only the new status and the date the user saw', async () => {
    api.patch.mockResolvedValueOnce({ data: { cancelled: true } });
    await expect(budgetService.setShiftCancelled(shift, true)).resolves.toEqual({ cancelled: true });
    expect(api.patch).toHaveBeenCalledWith('/api/finance/shifts/cafeshift/status', {
      expectedDate: shift.date, cancelled: true,
    });
  });
  it('cancels and restores without recording or deleting income', async () => {
    const { rerender } = render(<ScheduleEditor kind="shift" />);
    click('Edit Cafe');
    click('Cancel shift');
    expect(screen.getByRole('button', { name: 'Cancel shift' })).toBeDisabled();
    await screen.findByText(/Cafe cancelled/);
    expect(finance.setShiftCancelled).toHaveBeenCalledWith(finance.insights.shifts[0], true);
    expect(screen.getByLabelText('Shift name')).toHaveValue('');
    finance.insights.shifts = [{ ...shift, cancelled: true }];
    rerender(<ScheduleEditor kind="shift" />);
    expect(screen.getByText(/Cancelled · excluded from forecast/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark received' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Cafe' })).toBeNull();
    click('Restore shift');
    await screen.findByText(/Cafe restored as confirmed income/);
    expect(finance.setShiftCancelled).toHaveBeenLastCalledWith(finance.insights.shifts[0], false);
    expect(finance.settleShift).not.toHaveBeenCalled();
    expect(finance.deleteShift).not.toHaveBeenCalled();
    expect(finance.saveShift).not.toHaveBeenCalled();
  });
  it('previews the impact of shorter shifts before saving revised hours', async () => {
    render(<ScheduleEditor kind="shift" />);
    click('Edit Cafe');
    click('1 hour less');
    expect(screen.getByLabelText('Paid hours')).toHaveValue(5);
    expect(screen.getByText('$45 less than planned')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Paid hours'), { target: { value: '3.5' } });
    expect(screen.getByText('$157.50')).toBeInTheDocument();
    expect(screen.getByText('$112.50 less than planned')).toBeInTheDocument();
    expect(finance.saveShift).not.toHaveBeenCalled();
    click('Save changes');
    await screen.findByText('Shift shortened to 3.5 h. New gross pay $157.50.');
    expect(finance.saveShift).toHaveBeenCalledWith({ ...shift, hours: 3.5 });
    expect(finance.settleShift).not.toHaveBeenCalled();
  });
  it('retains unsaved hours if cancellation fails', async () => {
    finance.setShiftCancelled.mockResolvedValue({ ok: false, message: 'Refresh your plan.' });
    render(<ScheduleEditor kind="shift" />);
    click('Edit Cafe');
    fireEvent.change(screen.getByLabelText('Paid hours'), { target: { value: '1' } });
    expect(screen.getByRole('button', { name: '1 hour less' })).toBeDisabled();
    click('Cancel shift');
    expect(await screen.findByRole('alert')).toHaveTextContent('Refresh your plan.');
    expect(screen.getByLabelText('Paid hours')).toHaveValue(1);
    expect(screen.getByRole('button', { name: 'Cancel shift' })).toBeEnabled();
  });
});
