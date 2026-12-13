import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { budgetService } from '../services/budgetService';
import { setCurrency } from '../utils/formatCurrency';
import Loader from '../components/common/Loader';

export const FinanceContext = createContext(null);

// Mounted inside ProtectedRoute with a key tied to the user ID. Leaving that
// account unmounts all financial state, including forms and pending previews.
export function FinanceProvider({ children }) {
  const { logout } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const currentLoad = useRef(null);
  const mounted = useRef(false);

  const load = useCallback(async (background) => {
    // A user action can supersede a day refresh, never the other way around.
    if (!mounted.current || (background && currentLoad.current)) return;
    currentLoad.current?.abort();
    const controller = new AbortController();
    currentLoad.current = controller;
    try {
      const [next, rows] = await Promise.all([
        budgetService.getInsights(controller.signal),
        budgetService.getTransactions(50, '', 0, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setCurrency(next.preferences?.currency);
      setInsights(next);
      setTransactions(rows);
      setError('');
      return rows;
    } catch {
      if (controller.signal.aborted) return;
      if (background) {
        setError('Showing your last forecast. We’ll retry today’s update automatically.');
      } else {
        setError('Could not refresh your data. Check the connection and reload before making another change.');
        setInsights(null);
        setTransactions([]);
      }
    } finally {
      if (currentLoad.current === controller) currentLoad.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);
  const refreshTransactions = useCallback(async () => (await load(false)) ?? [], [load]);

  useEffect(() => {
    mounted.current = true;
    refreshTransactions();
    return () => {
      mounted.current = false;
      currentLoad.current?.abort();
    };
  }, [refreshTransactions]);

  const forecastDay = insights?.forecast?.today;
  const timeZone = insights?.preferences?.timezone || 'Australia/Sydney';
  useEffect(() => {
    if (!forecastDay) return;
    let formatter;
    try {
      formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      // The browser may lack this account's timezone. Keep the server's calendar date.
      return;
    }
    let retryAt = 0;
    let delay = 60_000;
    let timer;
    function checkDay() {
      clearTimeout(timer);
      if (document.hidden) return;
      // Compare local calendar dates, since daylight saving can change the length of a day.
      const now = Date.now();
      timer = setTimeout(checkDay, 60_000 - now % 60_000);
      if (currentLoad.current || now < retryAt) return;
      const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
      const today = [parts.year, parts.month, parts.day].join('-');
      if (today <= forecastDay) return;
      // A new server date resets this effect. Back off on errors or if the device is ahead.
      retryAt = now + delay;
      delay = Math.min(delay * 2, 3_600_000);
      load(true);
    }
    checkDay();
    document.addEventListener('visibilitychange', checkDay);
    window.addEventListener('pageshow', checkDay);
    window.addEventListener('focus', checkDay);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', checkDay);
      window.removeEventListener('pageshow', checkDay);
      window.removeEventListener('focus', checkDay);
    };
  }, [forecastDay, timeZone, load]);

  const actions = useMemo(() => {
    async function save(request) {
      if (!mounted.current) return { ok: false, message: 'This session has ended.' };
      let result;
      try {
        result = await request();
      } catch (e) {
        return { ok: false, message: e.response?.data?.message || 'Could not confirm the change. Refresh and check before trying again.' };
      }
      // A failed refresh never reports a successful write as failed.
      await refreshTransactions();
      return { ...result, ok: true };
    }
    return {
      addTransaction: (data) => save(() => budgetService.createTransaction(data)),
      importTransactions: (csv) => save(() => budgetService.importTransactions(csv)),
      connectDemoBank: (scenario) => save(() => budgetService.connectDemoBank(scenario)),
      disconnectDemoBank: () => save(() => budgetService.disconnectDemoBank()),
      savePlan: (data) => save(() => budgetService.savePlan(data)),
      saveSchedule: (row) => save(() => budgetService.saveItem('schedules', row)),
      saveShift: (row) => save(() => budgetService.saveItem('shifts', row)),
      setShiftCancelled: (item, cancelled) => save(() => budgetService.setShiftCancelled(item, cancelled)),
      deleteSchedule: (id) => save(() => budgetService.deleteItem('schedules', id)),
      deleteShift: (id) => save(() => budgetService.deleteItem('shifts', id)),
      settleSchedule: (id) => save(() => budgetService.settle('schedules/' + id, insights.schedules.find((row) => row.id === id)?.date)),
      settleShift: (id) => save(() => budgetService.settle('shifts/' + id, insights.shifts.find((row) => row.id === id)?.date)),
      settlePayday: () => save(() => budgetService.settle('plan', insights.plan?.nextPayday)),
    };
  }, [refreshTransactions, insights]);

  if (loading) return <div className="route-loader"><Loader label="Loading your finances" /></div>;
  if (!insights) return (
    <div className="route-loader">
      <div>
        <p role="alert">{error}</p>
        <button className="primary-button" onClick={refreshTransactions}>Retry</button>
        <button className="secondary-button" onClick={logout}>Logout</button>
      </div>
    </div>
  );
  const value = { transactions, insights, loading, error, ...actions, refreshTransactions };
  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}
