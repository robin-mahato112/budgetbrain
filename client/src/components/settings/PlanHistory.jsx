import { useEffect, useState } from 'react';
import Button from '../common/Button';
import { authService } from '../../services/authService';

const fields = {
  currentBalance: 'Balance', expectedIncome: 'Expected pay', safetyBuffer: 'Safety buffer',
  lastActualIncome: 'Actual pay received', lastPayday: 'Last payday', nextPayday: 'Next payday',
  incomeFrequency: 'Pay frequency', incomeVaries: 'Variable pay', paydayConfirmed: 'Payday confirmed',
  balanceUpdatedAt: 'Balance checked', baseCurrency: 'Plan currency', holidayPaydayRule: 'Holiday rule',
  recurringPatternId: 'Linked recurring payment', nextDueDate: 'Due date', nextExpectedAt: 'Expected date',
  protectionStatus: 'Protection', minimumPayment: 'Minimum payment', deletedAt: 'Removed',
  noEssentialsConfirmed: 'No essential bills confirmed',
};
const moneyFields = new Set(['currentBalance', 'expectedIncome', 'safetyBuffer', 'lastActualIncome', 'amount', 'minimumPayment']);
const localDateTime = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' });
const operations = { INSERT: 'Added', UPDATE: 'Updated', DELETE: 'Removed' };
function displayValue(key, value) {
  if (value == null) return 'Unset';
  if (moneyFields.has(key)) return Number(value).toFixed(2);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  // PostgreSQL stores these Prisma timestamps in UTC without a zone suffix.
  if (['balanceUpdatedAt', 'deletedAt'].includes(key)) return localDateTime.format(new Date(value.endsWith('Z') ? value : value + 'Z'));
  if (key === 'recurringPatternId') return 'Linked';
  return String(value).replaceAll('_', ' ');
}

export default function PlanHistory() {
  const [entries, setEntries] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [query, setQuery] = useState({ before: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    authService.getPlanHistory(query.before).then(result => {
      if (!active) return;
      setEntries(previous => query.before ? [...previous, ...result.entries] : result.entries);
      setNextCursor(result.nextCursor);
    }).catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query]);
  const load = before => {
    setLoading(true);
    setError(false);
    setQuery({ before });
  };
  return <div className="plan-history">
    {!loading && !error && !entries.length && <p>Your next plan change will appear here.</p>}
    {entries.length > 0 && <ol className="plan-history__list">{entries.map(entry => <li key={entry.id}>
      <details>
        <summary>{operations[entry.operation]} {entry.label} <time dateTime={entry.createdAt}>{localDateTime.format(new Date(entry.createdAt))} Sydney</time></summary>
        <dl>{Object.entries(entry.changes).map(([key, change]) => <div key={key}>
          <dt>{fields[key] || key.charAt(0).toUpperCase() + key.slice(1)}</dt>
          <dd>{displayValue(key, change.before)} → {displayValue(key, change.after)}</dd>
        </div>)}</dl>
      </details>
    </li>)}</ol>}
    {loading && <p role="status">Loading changes…</p>}
    {error && <><p role="alert">Your change history could not be loaded.</p><Button variant="secondary" onClick={() => load(query.before)}>Try again</Button></>}
    {nextCursor && !loading && !error && <Button variant="secondary" onClick={() => load(nextCursor)}>Load older changes</Button>}
  </div>;
}
