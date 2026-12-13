import {
  demoRows, demoScenario, demoSyncResult, listDemoBankScenarios,
} from '../../../server/services/bankProviders/mockBankProvider.js';

const personal = (row) => row.source !== 'demo_bank' && row.source !== 'demo_balance';

// A browser workspace has no provider credentials, consent flow or network sync.
export function bank(state, method, path, data, now = new Date()) {
  const { transactions, preferences = {} } = state;
  if (state.user?._id === 'private' && path.startsWith('/api/demo-bank/')) {
    throw new Error('Switch to the sample budget to use fictional bank scenarios.');
  }
  const snapshot = transactions.find((row) => row.source === 'demo_balance');
  switch (method + ' ' + path) {
    case 'GET /api/bank/status':
      return {
        configured: false, started: false, connected: false, verified: false,
        balance: null, syncedAt: null, currency: preferences.currency ?? 'AUD',
      };
    case 'GET /api/demo-bank/scenarios':
      return listDemoBankScenarios(preferences.timezone, now);
    case 'GET /api/demo-bank/balances':
      return snapshot ? [{
        name: snapshot.merchant, balance: snapshot.amount, lastSyncedAt: snapshot.createdAt,
      }] : [];
    case 'GET /api/demo-bank/transactions':
      return transactions.filter((row) => row.source === 'demo_bank').map((row) => ({ ...row }));
    case 'POST /api/demo-bank/connect':
    case 'POST /api/demo-bank/sync': {
      let scenario = data?.scenario;
      if (path.endsWith('/sync') && scenario === undefined && snapshot) {
        scenario = listDemoBankScenarios(preferences.timezone, now)
          .find((item) => snapshot.description?.startsWith('Demo ' + item.label + ' balance snapshot.'))?.id;
      }
      const connection = demoScenario(scenario, preferences.timezone, now);
      const stamp = now.toISOString();
      const userId = state.user?.id ?? state.user?._id ?? state.userId;
      const rows = demoRows(connection, connection.balance, connection.transactions, stamp).map((row) => ({
        ...row, id: crypto.randomUUID(), userId, occurredAt: stamp, createdAt: stamp, updatedAt: stamp, importKey: null,
      }));
      // Validate and construct the full replacement before changing the ledger.
      state.transactions = [...rows, ...transactions.filter(personal)];
      return demoSyncResult(connection, connection.balance, stamp);
    }
    case 'DELETE /api/demo-bank/disconnect':
      state.transactions = transactions.filter(personal);
      return { disconnected: true, removed: transactions.length - state.transactions.length };
    default:
      throw new Error('This browser demo supports fictional bank scenarios only.');
  }
}
