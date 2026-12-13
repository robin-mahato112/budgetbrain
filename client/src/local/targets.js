import { ensurePersonalTargets, ensureUniqueLimit, publicTarget, targetMonth, validateTarget } from '../../../server/services/targets.js';

export function targets(state, method, path, data, now = new Date()) {
  const match = /^\/api\/finance\/(budgets|goals|debts)(?:\/([^/]+))?$/.exec(path);
  if (!match || !(match[2] ? ['PATCH', 'DELETE'] : ['GET', 'POST']).includes(method)) {
    throw new Error('Unsupported goals and limits action.');
  }
  ensurePersonalTargets(state.transactions?.some(row => row.source === 'demo_balance'));
  const [, kind, id] = match;
  const month = targetMonth(state.preferences?.timezone, now);
  const rows = state[kind] || [];
  const current = kind === 'budgets' ? rows.filter(item => item.month === month) : rows;
  if (method === 'GET') return current.map(publicTarget);
  const original = id && current.find(item => item.id === id);
  if (id && !original) throw new Error('This item was removed or is no longer current.');
  if (method === 'DELETE') {
    rows.splice(rows.indexOf(original), 1);
    return { deleted: true };
  }
  const values = validateTarget(kind, data, month, Boolean(id));
  if (values.category) ensureUniqueLimit(current, values.category, id);
  const updated = publicTarget({ ...(original || { id: crypto.randomUUID() }), ...values });
  if (original) Object.assign(original, updated);
  else (state[kind] ??= []).push(updated);
  return { ...updated };
}
