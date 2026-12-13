import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Planner from '../pages/Planner';
import PaydaySetup from '../pages/PaydaySetup';
import ProtectedEssentials from '../pages/ProtectedEssentials';
import MoneyModePanel from '../components/dashboard/MoneyModePanel';
import MiniGuardPreview from '../components/dashboard/MiniGuardPreview';
import { budgetService } from '../services/budgetService';
import { chatService } from '../services/chatService';

let finance;
vi.mock('../hooks/useFinance', () => ({ useFinance: () => finance }));
vi.mock('../services/budgetService', () => ({ budgetService: { checkAffordability: vi.fn() } }));
vi.mock('../services/chatService', () => ({ chatService: { explainSafeToSpend: vi.fn(), explainPurchase: vi.fn() } }));

const date = '2026-01-05';
const rent = { id: 'bill', type: 'expense', name: 'Room rent', category: 'Housing', amount: 200, essential: true, date, frequency: 'weekly' };
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const success = () => vi.fn().mockResolvedValue({ ok: true });

describe('Payday planning', () => {
  beforeEach(() => {
    const days = Array.from({ length: 31 }, (_, i) => ({
      date: '2026-01-' + String(i + 1).padStart(2, '0'), balance: i < 4 ? 520 : 320,
      estimatedBalance: i < 4 ? 520 : 380, events: i === 4 ? [rent] : [],
    }));
    const horizons = [7, 14, 30].map((n) => ({ days: n, date: days[n].date, balance: 320, estimatedBalance: 380 }));
    finance = {
      insights: {
        forecast: { today: days[0].date, days, horizons },
        preferences: { timezone: 'Australia/Sydney', defaultPayday: 'Friday', paydayCadence: 'fortnightly' },
        alerts: [{ id: 'alert', message: 'Check the rent date.' }],
        moneyMode: {
          name: 'Freedom Mode', status: 'freedom', currentBalance: 520, hasBalance: true, nextPayday: '2026-01-15',
          dailySafe: 22.85, daysUntilPayday: 14, guiltFreeSpending: 320, recoveryGap: 0,
          confirmedIncome: 0, protectedMoney: 200, breakdown: [rent],
        },
        subscriptions: [{ merchant: 'Stream', amount: 13.99, nextDate: '2026-01-08', frequency: 'monthly' }],
        schedules: [rent], shifts: [],
      },
      savePlan: success(), saveSchedule: success(), deleteSchedule: success(), settleSchedule: success(),
      saveShift: success(), deleteShift: success(), settleShift: success(), settlePayday: success(),
    };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it('uses payday preferences for a new plan and keeps linked balances read-only', () => {
    finance.insights.linkedBalance = 614.15;
    render(<PaydaySetup />);
    expect(screen.getByLabelText('Next payday')).toHaveValue('2026-01-02');
    expect(screen.getByLabelText('Income frequency')).toHaveValue('fortnightly');
    expect(screen.getByLabelText('Current balance')).toHaveValue(614.15);
    expect(screen.getByLabelText('Current balance')).toHaveAttribute('readonly');
  });

  it('saves a reconciled balance without re-posting the payment or retaining stale dates', async () => {
    finance.insights.plan = { nextPayday: '2025-12-18', balance: 675, payAmount: 700, frequency: 'fortnightly', confidence: 'confirmed' };
    render(<PaydaySetup />);
    expect(screen.getByLabelText('Next payday')).toHaveValue('2026-01-15');
    change('Expected pay amount', '810.25');
    expect(screen.getByRole('button', { name: 'Mark pay received' })).toBeDisabled();
    click('Save payday setup');
    await screen.findByText(/Payday setup saved/);
    expect(finance.savePlan).toHaveBeenCalledWith({
      balance: 520, nextPayday: '2026-01-15', payAmount: 810.25, frequency: 'fortnightly', confidence: 'confirmed',
    });
    expect(finance.settlePayday).not.toHaveBeenCalled();
  });

  it('separates main payday settlement from saving', async () => {
    finance.insights.plan = { nextPayday: '2026-01-01', balance: 675, payAmount: 700, frequency: 'fortnightly', confidence: 'confirmed' };
    render(<PaydaySetup />);
    expect(screen.getByLabelText('Current balance')).toHaveValue(520);
    click('Mark pay received');
    await screen.findByText('Payday updated.');
    expect(finance.settlePayday).toHaveBeenCalledOnce();
    expect(finance.savePlan).not.toHaveBeenCalled();
  });

  it('keeps subscriptions as suggestions until explicitly added, and supports optional costs', async () => {
    render(<ProtectedEssentials />);
    click('Review');
    expect(screen.getByLabelText('Category')).toHaveValue('Subscriptions');
    expect(screen.getByLabelText('Amount')).toHaveValue(13.99);
    expect(finance.saveSchedule).not.toHaveBeenCalled();
    click('Save protected essential');
    await screen.findByText('Scheduled cost saved.');
    expect(finance.saveSchedule).toHaveBeenCalledWith({
      name: 'Stream', category: 'Subscriptions', type: 'expense', amount: 13.99,
      date: '2026-01-08', frequency: 'monthly', essential: false, confirmed: true,
    });
  });

  it('keeps distinct recurring charges at the same merchant available to review', () => {
    const original = finance.insights.subscriptions[0];
    finance.insights.subscriptions.push({ ...original, amount: 8 });
    finance.insights.schedules.push({ ...rent, id: 'stream', name: original.merchant,
      category: 'Subscriptions', amount: original.amount, frequency: original.frequency });
    render(<ProtectedEssentials />);
    click('Review');
    expect(screen.getByLabelText('Amount')).toHaveValue(8);
  });

  it('edits, settles and removes a specific scheduled item', async () => {
    render(<ProtectedEssentials />);
    click('Edit Room rent');
    change('Amount', '225.50');
    click('Save changes');
    await screen.findByText('Scheduled cost saved.');
    expect(finance.saveSchedule).toHaveBeenCalledWith({ ...rent, amount: 225.5, confirmed: true });
    click('Mark paid');
    await screen.findByText('Payment recorded.');
    expect(finance.settleSchedule).toHaveBeenCalledWith('bill');
    click('Delete Room rent');
    await screen.findByText('Removed from your plan.');
    expect(finance.deleteSchedule).toHaveBeenCalledWith('bill');
  });

  it('preserves entries when a save fails', async () => {
    finance.saveSchedule.mockResolvedValue({ ok: false, message: 'Refresh your session.' });
    render(<PaydaySetup />);
    change('Income source', 'Weekend job');
    change('Income amount', '86.40');
    click('Save income');
    expect(await screen.findByRole('alert')).toHaveTextContent('Refresh your session.');
    expect(screen.getByLabelText('Income source')).toHaveValue('Weekend job');
    expect(finance.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ type: 'income', confirmed: false, amount: 86.4 }));
  });

  it('changes forecast horizons and reveals a day’s payments and alerts', () => {
    render(<Planner />);
    expect(screen.getByText('Check the rent date.')).toBeInTheDocument();
    click(/7 days/);
    const calendar = screen.getByRole('group', { name: 'Forecast dates' });
    expect(within(calendar).getAllByRole('button')).toHaveLength(8);
    click(/5 Jan, 1 payment/);
    expect(screen.getAllByText(/Room rent/)).toHaveLength(2);
    expect(screen.getByText('$320 at close')).toBeInTheDocument();
    expect(screen.getByText(/closing balance would be \$380/)).toBeInTheDocument();
    click(/14 days/);
    expect(within(calendar).getAllByRole('button')).toHaveLength(15);
    click(/30 days/);
    expect(within(calendar).getAllByRole('button')).toHaveLength(31);
  });

  it('calculates shift pay to cents and saves only the pay inputs', async () => {
    render(<Planner />);
    change('Shift name', 'Sunday afternoon');
    change('Paid hours', '7.5');
    change('Hourly rate', '30.25');
    change('Rate multiplier', '1.5');
    expect(screen.getByText('$340.31')).toBeInTheDocument();
    click('Save shift');
    await screen.findByText('Shift saved to your forecast.');
    expect(finance.saveShift).toHaveBeenCalledWith({
      name: 'Sunday afternoon', date: '2026-01-01', hours: 7.5, hourlyRate: 30.25, multiplier: 1.5, confirmed: false,
    });
  });

  it('keeps shift actions separate from income schedules and respects cancellation', async () => {
    finance.insights.shifts = [{ id: 'sun', name: 'Sunday', date, hours: 7, hourlyRate: 21, multiplier: 1, confirmed: false }];
    render(<Planner />);
    click('Edit Sunday');
    change('Rate multiplier', '1.5');
    click('Save changes');
    await screen.findByText('Shift saved to your forecast.');
    expect(finance.saveShift).toHaveBeenCalledWith({ ...finance.insights.shifts[0], multiplier: 1.5 });
    window.confirm.mockReturnValueOnce(false);
    click('Mark received');
    expect(finance.settleShift).not.toHaveBeenCalled();
    click('Mark received');
    await screen.findByText('Payment recorded.');
    expect(finance.settleShift).toHaveBeenCalledWith('sun');
    click('Delete Sunday');
    await screen.findByText('Removed from your plan.');
    expect(finance.deleteShift).toHaveBeenCalledWith('sun');
    expect(finance.saveSchedule).not.toHaveBeenCalled();
    expect(finance.settleSchedule).not.toHaveBeenCalled();
  });

  it('explains the shortfall from money arriving after a bill and lists actions once', () => {
    Object.assign(finance.insights.moneyMode, {
      status: 'recovery', name: 'Recovery Mode', currentBalance: 190, confirmedIncome: 50,
      timingBuffer: 50, guiltFreeSpending: 0, recoveryGap: 10, message: 'Start with rent.',
      survivalPriorities: ['Rent is due first.'], pauseOrReduce: ['Review gym membership.'],
    });
    finance.insights.alerts = [{ id: 'recoveryAlert', message: 'Start with rent.' }];
    render(<MoneyModePanel />);
    expect(screen.getByText('Start with rent.')).toBeInTheDocument();
    expect(screen.getByText('Rent is due first.')).toBeInTheDocument();
    expect(screen.getByText('Review gym membership.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('How this amount is calculated'));
    expect(screen.getByText('Set aside until deposits arrive')).toBeInTheDocument();
    expect(screen.getByText('-$10')).toBeInTheDocument();
  });

  it('disables personal input for sample data while keeping the forecast visible', () => {
    finance.insights.demoBank = { connected: true };
    const { rerender } = render(<Planner />);
    expect(screen.getByText('Financial calendar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save shift' })).not.toBeInTheDocument();
    rerender(<PaydaySetup />);
    expect(screen.queryByRole('button', { name: 'Save payday setup' })).not.toBeInTheDocument();
    rerender(<ProtectedEssentials />);
    expect(screen.queryByRole('button', { name: 'Save protected essential' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Disconnect the demo bank' })).toHaveAttribute('href', '/connect-bank');
  });

  it('uses the server allowance, hides the AI request by default and invalidates stale simulations', async () => {
    budgetService.checkAffordability.mockResolvedValue({
      affordable: true, message: 'Purchase fits.', horizons: [{ days: 7, date: '2026-01-08', balance: 290 }],
    });
    render(<><MoneyModePanel /><MiniGuardPreview /></>);
    expect(screen.getByText('$22.85')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Explain this' })).not.toBeInTheDocument();
    change('Purchase amount', '30');
    click('Check purchase');
    await screen.findByText('Purchase fits.');
    expect(screen.getByText('$290')).toBeInTheDocument();
    change('Purchase amount', '60');
    expect(screen.queryByText('Purchase fits.')).not.toBeInTheDocument();
  });

  it('highlights a shortfall and links to opt-in without calling AI by default', async () => {
    budgetService.checkAffordability.mockResolvedValue({
      ok: true, affordable: false, recoveryGap: 50, safeToSpendBefore: 320, message: 'Shortfall before payday.',
    });
    render(<MoneyModePanel />);
    change('Purchase amount', '370');
    click('Check purchase');
    const warning = await screen.findByText('$50.00 short before payday');
    expect(warning.closest('.afford-result')).toHaveClass('plan-caution');
    expect(screen.getByText('You have $320 available for this $370 purchase.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review AI settings' })).toHaveAttribute('href', '/settings#ai');
    expect(screen.queryByRole('button', { name: 'Explain this purchase' })).toBeNull();
    expect(chatService.explainPurchase).not.toHaveBeenCalled();
  });

  it('requests purchase explanations explicitly and excludes optional labels', async () => {
    finance.insights.preferences.allowAiFinancialSummary = true;
    budgetService.checkAffordability.mockResolvedValue({
      ok: true, affordable: false, recoveryGap: 50, safeToSpendBefore: 320, message: 'Shortfall before payday.', revision: 'A',
    });
    chatService.explainPurchase.mockResolvedValue({ explanation: 'Your protected costs would go uncovered.' });
    render(<MoneyModePanel />);
    change('Purchase amount', '370');
    change('Description', 'Private memo');
    change('Category', 'Private category');
    click('Check purchase');
    await screen.findByText('$50.00 short before payday');
    expect(chatService.explainPurchase).not.toHaveBeenCalled();
    click('Explain this purchase');
    await screen.findByText('Your protected costs would go uncovered.');
    expect(chatService.explainPurchase).toHaveBeenCalledWith(370, 'A');
    change('Purchase amount', '250');
    expect(screen.queryByText('Your protected costs would go uncovered.')).toBeNull();
    expect(screen.queryByText('$50.00 short before payday')).toBeNull();
  });

  it('keeps the calculated check visible when AI is not configured', async () => {
    finance.insights.preferences.allowAiFinancialSummary = true;
    budgetService.checkAffordability.mockResolvedValue({
      ok: true, affordable: true, message: 'Purchase fits.', revision: 'B',
    });
    chatService.explainPurchase.mockRejectedValueOnce({ response: { data: { error: { code: 'AI_NOT_CONFIGURED' } } } });
    render(<MoneyModePanel />);
    change('Purchase amount', '5');
    click('Check purchase');
    await screen.findByText('Purchase fits.');
    click('Explain this purchase');
    await screen.findByText(/AI is unavailable right now/);
    expect(screen.getByText('Purchase fits.')).toBeInTheDocument();
  });

  it('disables purchase checks and hides spending during incomplete setup', () => {
    finance.insights.moneyMode.status = 'setup';
    render(<><MoneyModePanel /><MiniGuardPreview /></>);
    expect(screen.queryByRole('button', { name: 'Check purchase' })).not.toBeInTheDocument();
    expect(screen.queryByText(/\$320/)).not.toBeInTheDocument();
  });

  it('shows the AI explanation only while consent is active', async () => {
    chatService.explainSafeToSpend.mockResolvedValue({ explanation: 'The forecast includes rent.' });
    finance.insights.preferences.allowAiFinancialSummary = true;
    const { rerender } = render(<MoneyModePanel />);
    click('Explain this');
    await screen.findByText('The forecast includes rent.');
    finance.insights.preferences.allowAiFinancialSummary = false;
    rerender(<MoneyModePanel />);
    await waitFor(() => expect(screen.queryByText('The forecast includes rent.')).not.toBeInTheDocument());
  });
});
