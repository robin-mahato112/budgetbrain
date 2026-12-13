import { useEffect, useRef, useState } from 'react';
import { Landmark, RefreshCw, Unplug } from 'lucide-react';
import { Link } from 'react-router-dom';
import Button from '../common/Button';
import Card from '../common/Card';
import api from '../../services/api';
import { useFinance } from '../../hooks/useFinance';
import './LinkedBank.css';

const money = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

export default function LinkedBank() {
  return import.meta.env.VITE_BROWSER_APP === 'true' ? null : <LiveBank />;
}

function LiveBank() {
  const { insights, refreshTransactions } = useFinance();
  const [status, setStatus] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const active = useRef(null);
  const demo = insights?.demoBank?.connected;
  const canSync = status?.configured && status.verified && status.currency === 'AUD' && !demo;

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    setError('');
    // Ignore provider callback parameters. Only our authenticated API
    // determines which user, account and balance belong to this session.
    api.get('/api/bank/status', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setStatus(data); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not check bank availability.'); });
    return () => controller.abort();
  }, [attempt]);

  async function run(action) {
    const { signal } = active.current;
    if (busy || signal.aborted) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action(signal);
    } catch (err) {
      if (!signal.aborted) {
        setError(err.response?.data?.message || 'Could not reach the bank. Please try again.');
        // A pending profile can exist if consent URL generation failed.
        try {
          const { data } = await api.get('/api/bank/status', { signal });
          setStatus(data);
        } catch { /* Preserve the original error. */ }
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const consent = (manage = false) => run(async (signal) => {
    const { data } = await api.post('/api/bank/consent', { accepted: true, manage }, { signal });
    const target = new URL(data.url);
    if (target.origin !== 'https://consent.basiq.io' || target.pathname !== '/home') throw new Error();
    if (!signal.aborted) window.location.assign(target.href);
  });

  const loadAccounts = () => run(async (signal) => {
    setChoice('');
    setAccounts([]);
    const { data } = await api.get('/api/bank/accounts', { signal });
    setAccounts(data);
    if (!data.length) setNotice('No eligible account yet. Finish consent, then check again in a minute.');
  });

  const update = (disconnect = false) => run(async (signal) => {
    if (disconnect) {
      if (!window.confirm('Disconnect Basiq and remove its balance, connection and imported bank transactions? Other entries will stay.')) return;
      await api.delete('/api/bank/disconnect', { signal });
      setStatus({ ...status, connected: false, started: false, balance: null, syncedAt: null });
      setNotice('Disconnected. Linked bank data removed.');
    } else {
      const { data } = await api.post('/api/bank/sync', choice ? { accountKey: choice } : {}, { signal });
      setStatus({ ...status, ...data });
      setNotice(data.imported === 1 ? 'Imported 1 new transaction.' : 'Imported ' + data.imported + ' new transactions.');
    }
    setAccounts([]);
    setChoice('');
    if (signal.aborted) return;
    try { await refreshTransactions(); }
    catch { setError('Bank changes saved. Reload to refresh the dashboard.'); }
  });

  return (
    <Card className="linked-bank">
      <div className="card-heading">
        <div>
          <span className="card-heading__eyebrow">Basiq · Read-only</span>
          <h2>Australian bank account</h2>
        </div>
        <Landmark size={21} />
      </div>
      {!status && !error && <p role="status">Checking availability…</p>}
      {!status && error && <Button onClick={() => setAttempt((n) => n + 1)}>Retry</Button>}
      {status && !status.configured && (
        <p>Bank linking is unavailable on this server. You can <Link to="/transactions">import a CSV</Link> or use the demo bank.</p>
      )}
      {status?.configured && !status.connected && (
        !status.verified ? <p><Link to="/settings">Verify your email</Link> to link a bank.</p>
        : status.currency !== 'AUD' ? <p>Use AUD in <Link to="/settings">Payday preferences</Link> to link a bank.</p>
        : demo ? <p>Disconnect the demo bank before linking your own account.</p>
        : <p>Continue to share your verified email with Basiq and review its consent screen. When you return, select one AUD savings or transaction account. Your bank login stays outside BudgetBrain.</p>
      )}
      {status?.connected && (
        <p>Linked balance <strong>{money.format(status.balance)}</strong> · Bank data as of {new Date(status.syncedAt).toLocaleString('en-AU')}</p>
      )}
      {canSync && (
        <>
          <p>Sync uses the latest balance available through Basiq and up to 90 days of posted transactions. Avoid importing the same entries by CSV.</p>
          {!status.connected && (
            <div className="linked-bank__actions">
              <Button variant={status.started ? 'secondary' : 'primary'} disabled={busy} onClick={() => consent()}>
                {status.started ? 'Resume consent' : 'Continue to Basiq'}
              </Button>
              {status.started && <Button disabled={busy} onClick={loadAccounts}>Find accounts</Button>}
            </div>
          )}
          {accounts.length > 0 && (
            <label>Account to sync
              <select value={choice} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
                <option value="">Choose an AUD account</option>
                {accounts.map(({ key, label, balance }, index) => (
                  <option key={key} value={key}>{index + 1}. {label} · {money.format(balance)}</option>
                ))}
              </select>
            </label>
          )}
          {(status.connected || accounts.length > 0) && (
            <div className="linked-bank__actions">
              <Button icon={RefreshCw} disabled={busy || (!status.connected && !choice)} onClick={() => update()}>Sync bank</Button>
              {status.connected && <Button variant="secondary" disabled={busy} onClick={() => consent(true)}>Manage consent</Button>}
            </div>
          )}
        </>
      )}
      {status?.started && (
        <Button icon={Unplug} variant="secondary" disabled={busy} onClick={() => update(true)}>Disconnect Basiq</Button>
      )}
      {busy && <p role="status">Contacting Basiq…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </Card>
  );
}
