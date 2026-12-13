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

  const refreshTransactions = useCallback(async () => {
    if (!mounted.current) return [];
    currentLoad.current?.abort();
    const controller = new AbortController();
    currentLoad.current = controller;
    try {
      const [next, rows] = await Promise.all([
        budgetService.getInsights(controller.signal),
        budgetService.getTransactions(50, '', 0, controller.signal),
      ]);
      if (controller.signal.aborted) return [];
      setCurrency(next.preferences?.currency);
      setInsights(next);
      setTransactions(rows);
      setError('');
      return rows;
    } catch {
      if (!controller.signal.aborted) {
        setError('Could not refresh your data. Check the connection and reload before making another change.');
        setInsights(null);
        setTransactions([]);
      }
      return [];
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    refreshTransactions();
    return () => {
      mounted.current = false;
      currentLoad.current?.abort();
    };
  }, [refreshTransactions]);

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
