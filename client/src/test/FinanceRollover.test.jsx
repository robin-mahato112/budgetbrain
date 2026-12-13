import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinanceProvider } from '../context/FinanceContext';
import { useFinance } from '../hooks/useFinance';
import { budgetService } from '../services/budgetService';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ logout: vi.fn() }) }));
vi.mock('../services/budgetService', () => ({
  budgetService: { getInsights: vi.fn(), getTransactions: vi.fn() },
}));

const snapshot = (today, timezone = 'Australia/Sydney') => ({
  forecast: { today }, preferences: { timezone }, alerts: [{ message: 'Alerts for ' + today }],
});
const { getInsights, getTransactions } = budgetService;
function Screen() {
  const { insights, transactions, error, refreshTransactions } = useFinance();
  return (
    <>
      <input aria-label="Draft" />
      <p>{insights.alerts[0].message}</p>
      <p>{transactions[0]?.merchant}</p>
      {error && <p role="alert">{error}</p>}
      <button onClick={refreshTransactions}>Refresh</button>
    </>
  );
}
async function show(first = snapshot('2026-01-01')) {
  getInsights.mockResolvedValueOnce(first);
  getTransactions.mockResolvedValueOnce([{ merchant: 'Original' }]);
  let view;
  await act(async () => {
    view = render(<FinanceProvider><Screen /></FinanceProvider>);
  });
  return view;
}
const advance = async (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
let hidden;
function visibility(value) {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('Signed-in account day rollover', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:59:58Z')); // 23:59:58 Sydney daylight time.
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    getInsights.mockResolvedValue(snapshot('2026-01-02'));
    getTransactions.mockResolvedValue([{ merchant: 'Latest' }]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
    vi.useRealTimers();
  });

  it('updates visible alerts at account midnight, retaining edits and avoiding repeat loads', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'unsaved' } });
    await advance(1999);
    expect(getInsights).toHaveBeenCalledOnce();
    await advance(1);
    expect(screen.getByText('Alerts for 2026-01-02')).toBeInTheDocument();
    expect(screen.getByText('Latest')).toBeInTheDocument();
    expect(screen.getByLabelText('Draft')).toHaveValue('unsaved');
    await advance(10 * 60_000);
    expect(getInsights).toHaveBeenCalledTimes(2);
    expect(getTransactions).toHaveBeenCalledTimes(2);
  });

  it('pauses while hidden and coalesces wake-up events across several missed days', async () => {
    await show();
    await act(async () => visibility(true));
    await advance(3 * 86400000);
    expect(getInsights).toHaveBeenCalledOnce();
    getInsights.mockResolvedValueOnce(snapshot('2026-01-04'));
    await act(async () => {
      visibility(false);
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByText('Alerts for 2026-01-04')).toBeInTheDocument();
    expect(getInsights).toHaveBeenCalledTimes(2);
    expect(getTransactions).toHaveBeenCalledTimes(2);
  });

  it('uses the new account timezone after preferences change, including fractional offsets', async () => {
    await show();
    getInsights.mockResolvedValueOnce(snapshot('2026-01-01', 'Australia/Adelaide'));
    await act(async () => { fireEvent.click(screen.getByText('Refresh')); });
    await advance(30 * 60_000);
    expect(getInsights).toHaveBeenCalledTimes(2);
    getInsights.mockResolvedValueOnce(snapshot('2026-01-02', 'Australia/Adelaide'));
    await advance(2000);
    expect(screen.getByText('Alerts for 2026-01-02')).toBeInTheDocument();
    expect(getInsights).toHaveBeenCalledTimes(3);
  });

  it('recognises the next midnight on a 23-hour day in Sydney', async () => {
    vi.setSystemTime(new Date('2026-10-03T14:00:00Z'));
    await show(snapshot('2026-10-04'));
    getInsights.mockResolvedValueOnce(snapshot('2026-10-05'));
    vi.setSystemTime(new Date('2026-10-04T12:59:00Z'));
    await advance(59_999);
    expect(getInsights).toHaveBeenCalledOnce();
    await advance(1);
    expect(screen.getByText('Alerts for 2026-10-05')).toBeInTheDocument();
  });

  it('backs off when the device reaches midnight before the server does', async () => {
    await show();
    getInsights.mockResolvedValueOnce(snapshot('2026-01-01')).mockResolvedValueOnce(snapshot('2026-01-01'));
    await advance(2000);
    await act(async () => { visibility(false); window.dispatchEvent(new Event('focus')); });
    expect(getInsights).toHaveBeenCalledTimes(2);
    await advance(120_000);
    expect(getInsights).toHaveBeenCalledTimes(3);
    await advance(60_000);
    expect(getInsights).toHaveBeenCalledTimes(4);
    expect(screen.getByText('Alerts for 2026-01-02')).toBeInTheDocument();
  });

  it('preserves the previous snapshot and form when a refresh fails, then retries', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'keep me' } });
    getTransactions.mockRejectedValueOnce(new Error('offline'));
    await advance(2000);
    expect(screen.getByRole('alert')).toHaveTextContent('Showing your last forecast');
    expect(screen.getByText('Alerts for 2026-01-01')).toBeInTheDocument();
    expect(screen.getByText('Original')).toBeInTheDocument();
    expect(screen.getByLabelText('Draft')).toHaveValue('keep me');
    await advance(60_000);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Latest')).toBeInTheDocument();
    expect(screen.getByLabelText('Draft')).toHaveValue('keep me');
  });

  it('prioritises user refreshes and discards stale responses even if an aborted load completes', async () => {
    await show();
    let resolveLate;
    getTransactions.mockReturnValueOnce(new Promise((resolve) => { resolveLate = resolve; }));
    await advance(2000);
    const signal = getInsights.mock.calls[1][0];
    await act(async () => { fireEvent.click(screen.getByText('Refresh')); });
    expect(signal.aborted).toBe(true);
    await act(async () => resolveLate([{ merchant: 'Stale' }]));
    expect(screen.getByText('Latest')).toBeInTheDocument();
    expect(screen.queryByText('Stale')).toBeNull();
    expect(getInsights).toHaveBeenCalledTimes(3);
  });

  it('never interrupts a foreground load and removes timers and listeners on sign-out', async () => {
    const { unmount } = await show();
    getInsights.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByText('Refresh'));
    const signal = getInsights.mock.calls[1][0];
    await advance(62_000);
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { visibility(false); window.dispatchEvent(new Event('focus')); });
    await advance(60_000);
    expect(getInsights).toHaveBeenCalledTimes(2);
  });

  it('keeps the server calendar if this browser cannot format the saved timezone', async () => {
    await show(snapshot('2026-01-01', 'Unsupported/Zone'));
    await advance(62_000);
    expect(screen.getByText('Alerts for 2026-01-01')).toBeInTheDocument();
    expect(getInsights).toHaveBeenCalledOnce();
  });
});
