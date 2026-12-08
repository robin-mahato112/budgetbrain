import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../common/Button';
import Card from '../common/Card';
import { useFinance } from '../../hooks/useFinance';
import { balanceComparisonService } from '../../services/balanceComparisonService';
import { formatCurrency } from '../../utils/formatCurrency';

const amount = cents => formatCurrency(cents / 100, { decimals: 2, currency: 'AUD' });

export default function BalanceComparison() {
  const { refreshTransactions } = useFinance();
  const [sandbox, setSandbox] = useState(false);
  const [source, setSource] = useState('sample');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    balanceComparisonService.sources().then(data => {
      if (active) setSandbox(data.basiqSandbox);
    }).catch(() => { if (active) setError('Sandbox availability could not be checked. You can still compare a loaded sample.'); });
    return () => { active = false; };
  }, []);

  async function compare() {
    setBusy(true); setMessage(''); setError(''); setPreview(null);
    try { setPreview(await balanceComparisonService.preview(source)); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not compare balances. Try again.'); }
    finally { setBusy(false); }
  }

  async function accept() {
    setBusy(true); setMessage(''); setError('');
    try {
      const saved = await balanceComparisonService.confirm(preview);
      setMessage('Your plan balance is now ' + amount(saved.balanceCents) + '.');
      try { await refreshTransactions(); }
      catch { setMessage('Balance saved. Refresh the dashboard for the updated calculation.'); }
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Confirmation could not be verified. Compare the balances again.');
    } finally { setPreview(null); setBusy(false); }
  }

  return <Card className="source-card">
    <h2>Compare balances</h2>
    <p>Compare your plan with a fictional account and choose which balance to use.</p>
    {sandbox && <label className="field">Balance source
      <select value={source} disabled={busy} onChange={event => { setSource(event.target.value); setPreview(null); setError(''); setMessage(''); }}>
        <option value="sample">Loaded sample account</option><option value="basiq-sandbox">Basiq Hooli sandbox</option>
      </select>
    </label>}
    {source === 'basiq-sandbox' && <p>Reads the last reported AUD balance from your configured Hooli test account. The comparison uses the lower of available funds and account balance.</p>}
    <div className="source-card__actions"><Button disabled={busy} onClick={compare}>Compare {source === 'sample' ? 'sample' : 'sandbox'} balance</Button></div>
    {preview && <div className="settings-form">
      <dl className="payday-plan__numbers">
        <div><dt>Entered balance</dt><dd>{preview.manualCents === null ? 'Not entered' : amount(preview.manualCents)}</dd></div>
        <div><dt>{source === 'sample' ? 'Fictional sample' : 'Hooli sandbox'}</dt><dd>{amount(preview.sourceCents)}</dd></div>
        {preview.differenceCents !== null && <div><dt>Difference</dt><dd>{amount(preview.differenceCents)}</dd></div>}
      </dl>
      <small>Source snapshot from {new Date(preview.observedAt).toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })} (Sydney).</small>
      <div className="onboarding-actions">
        <Button disabled={busy} onClick={accept}>Use {amount(preview.sourceCents)} in my plan</Button>
        <Button disabled={busy} variant="secondary" onClick={() => { setPreview(null); setMessage('Kept your existing plan.'); }}>Keep my plan</Button>
      </div>
    </div>}
    {message && <p role="status">{message} <Link to="/">View dashboard</Link></p>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </Card>;
}
