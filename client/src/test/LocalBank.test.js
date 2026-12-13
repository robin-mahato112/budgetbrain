import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildForecast } from '../../../server/services/forecast.js';
import { AuthContext } from '../context/AuthContext';
import DemoBankPanel from '../components/dashboard/DemoBankPanel';
import LinkedBank from '../components/dashboard/LinkedBank';
import { bank } from '../local/bank';

const now = new Date('2026-12-30T15:30:00.000Z');
const state = () => ({ transactions: [], preferences: { timezone: 'Australia/Sydney' } });
const connect = (workspace, scenario) => bank(workspace, 'POST', '/api/demo-bank/connect', { scenario }, now);

afterEach(() => vi.unstubAllEnvs());

describe('browser-only bank scenarios', () => {
  it('shows no provider UI and cannot call real bank actions', () => {
    vi.stubEnv('VITE_BROWSER_APP', 'true');
    expect(render(createElement(LinkedBank)).container).toBeEmptyDOMElement();
    expect(bank(state(), 'GET', '/api/bank/status')).toMatchObject({ configured: false, connected: false });
    expect(() => bank(state(), 'POST', '/api/bank/consent')).toThrow(/fictional/);
  });

  it('keeps fictional banking out of the private workspace and offers manual alternatives', () => {
    vi.stubEnv('VITE_BROWSER_APP', 'true');
    const workspace = { ...state(), user: { _id: 'private' } };
    expect(() => connect(workspace, 'freedom')).toThrow(/sample budget/);
    expect(() => bank(workspace, 'POST', '/api/demo-bank/sync')).toThrow(/sample budget/);
    expect(workspace.transactions).toEqual([]);
    const panel = render(createElement(MemoryRouter, {
      future: { v7_startTransition: true, v7_relativeSplatPath: true },
    }, createElement(AuthContext.Provider, { value: workspace }, createElement(DemoBankPanel))));
    expect(panel.getByText(/Switch to the sample budget/)).toBeInTheDocument();
    expect(panel.queryByRole('combobox')).not.toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Update your balance' })).toHaveAttribute('href', '/payday-setup');
    expect(panel.getByRole('link', { name: 'Import a CSV' })).toHaveAttribute('href', '/transactions');
  });

  it('uses the local calendar at year end and returns empty records before connecting', () => {
    const workspace = state();
    const list = () => bank(workspace, 'GET', '/api/demo-bank/scenarios', undefined, now);
    expect(list()).toHaveLength(5);
    expect(list()[0].nextPayday).toBe('2027-01-05');
    workspace.preferences.timezone = 'UTC';
    expect(list()[0].nextPayday).toBe('2027-01-04');
    expect(bank(workspace, 'GET', '/api/demo-bank/balances')).toEqual([]);
    expect(bank(workspace, 'GET', '/api/demo-bank/transactions')).toEqual([]);
  });

  it.each([
    ['freedom', 227.4, 0], ['watch', 80, 0], ['recovery', 0, 340], ['student', 55, 0], ['renter', 0, 50],
  ])('uses the shared %s fixture and a dated snapshot for the actual forecast', (scenario, safe, gap) => {
    const workspace = state();
    const result = connect(workspace, scenario);
    const { moneyMode, demoBank } = buildForecast(workspace.transactions, { now });
    expect(moneyMode).toMatchObject({ guiltFreeSpending: safe, recoveryGap: gap, nextPayday: result.nextPayday });
    expect(demoBank).toMatchObject({ connected: true, scenarioLabel: result.scenarioLabel });
    expect(bank(workspace, 'GET', '/api/demo-bank/balances')).toEqual([
      { name: 'Demo bank balance', balance: result.balance, lastSyncedAt: now.toISOString() },
    ]);
    const rows = bank(workspace, 'GET', '/api/demo-bank/transactions');
    expect(rows).toHaveLength(workspace.transactions.length - 1);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    for (const row of rows) {
      expect(row).toMatchObject({ createdAt: now.toISOString(), occurredAt: now.toISOString(), source: 'demo_bank' });
      expect(['INCOME', 'EXPENSE']).toContain(row.type);
    }
  });

  it('resyncs, switches and disconnects without losing personal records or duplicating demos', () => {
    const workspace = { ...state(), plan: { balance: 425 }, schedules: [{ name: 'Internet' }] };
    const existing = { source: 'manual', amount: 25 };
    const addition = { source: 'csv', amount: 75 };
    workspace.transactions.push(existing);
    connect(workspace, 'watch');
    const count = workspace.transactions.length;
    expect(bank(workspace, 'POST', '/api/demo-bank/sync', {}, now).scenario).toBe('watch');
    expect(workspace.transactions).toHaveLength(count);
    workspace.transactions.push(addition);
    const before = structuredClone(workspace);
    expect(() => connect(workspace, '__proto__')).toThrow(/valid demo/);
    expect(workspace).toEqual(before);
    connect(workspace, 'recovery');
    expect(workspace.transactions.filter((row) => row.source === 'demo_balance')).toHaveLength(1);
    expect(bank(workspace, 'GET', '/api/demo-bank/balances')[0].balance).toBe(-180);
    const disconnect = () => bank(workspace, 'DELETE', '/api/demo-bank/disconnect');
    const removed = workspace.transactions.length - 2;
    expect(disconnect()).toEqual({ disconnected: true, removed });
    expect(disconnect().removed).toBe(0);
    expect(workspace.transactions).toEqual([existing, addition]);
    expect(workspace.plan).toEqual(before.plan);
    expect(workspace.schedules).toEqual(before.schedules);
  });
});
