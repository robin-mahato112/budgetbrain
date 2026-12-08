import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Circle, ShieldCheck, ShoppingBag } from 'lucide-react';
import { useFinance } from '../../hooks/useFinance';
import { budgetService } from '../../services/budgetService';
import PlanExplanation from './PlanExplanation';
import { formatCurrency as formatAmount } from '../../utils/formatCurrency';
import Button from '../common/Button';
import Card from '../common/Card';

export default function MoneyModePanel() {
  const { insights, financialState, refreshTransactions } = useFinance();
  const formatCurrency = (value) => formatAmount(value, { currency: financialState?.currency, decimals: 2 });
  const [form, setForm] = useState({ amount: '', category: '', description: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState('');
  const [deductFromBalance, setDeductFromBalance] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const mode = insights?.moneyMode;
  const pressure = insights?.moneyPressure;

  if (!mode) return null;
  const isRecovery = mode.status === 'recovery';
  const isSetup = mode.status === 'setup';
  const action = isRecovery
    ? 'Pause non-essential spending and get back to zero first.'
    : isSetup
      ? 'Confirm your balance, payday and essentials. We’ll work out what’s left.'
      : `An estimated ${formatCurrency(mode.suggestedSpendingLimit || 0)} remains after your entered costs. Keep your balance up to date.`;
  const paydayNeedsReview = financialState?.readiness?.checks?.some((check) => check.id === 'payday' && !check.ok);
  const nextPayday = paydayNeedsReview ? 'Confirm date' : mode.nextPayday || 'Not set';

  const submit = async (event) => {
    event.preventDefault();
    if (checking || saving || isSetup) return;
    setChecking(true);
    setError('');
    setResult(null);
    setSaved('');
    setDeductFromBalance(false);
    try {
      const purchase = purchaseDate ? { ...form, date: purchaseDate } : form;
      const assessment = await budgetService.checkAffordability(purchase);
      setResult({ ...assessment, requestId: crypto.randomUUID() });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not check this purchase right now.');
    } finally { setChecking(false); }
  };
  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setResult(null);
    setSaved('');
    setError('');
  };
  const logPurchase = async () => {
    if (saving || !result?.canLog) return;
    setSaving(true);
    setError('');
    try {
      await budgetService.logPurchase({
        ...form, date: result.date, requestId: result.requestId,
        previewRevision: result.previewRevision, deductFromBalance,
      });
      setResult(null);
      setForm({ amount: '', category: '', description: '' });
      setPurchaseDate('');
      setSaved(deductFromBalance ? 'Purchase logged and deducted from your entered balance.' : 'Purchase logged. Your entered balance stays the same.');
      try { await refreshTransactions(); }
      catch { setSaved('Purchase logged. Reload the dashboard to refresh the balances.'); }
    } catch (requestError) {
      if (requestError.response?.status === 409) setResult(null);
      setError(requestError.response?.data?.message || 'Could not confirm the save. Retry this purchase to check its receipt.');
    } finally { setSaving(false); }
  };

  return (
    <section className={`money-mode-panel money-mode-panel--${mode.status}`} aria-label="Your money mode">
      <Card className="money-mode-card">
        <div className="money-mode-card__header">
          <span className="hero-kicker"><ShieldCheck size={18} /> YOUR PAYDAY PICTURE</span>
          <span className="mode-badge"><span aria-hidden="true" />{{ HEALTHY: 'Healthy', TIGHT: 'Tight', SHORTFALL: 'Shortfall · Recovery Mode', SETUP_INCOMPLETE: 'Setup incomplete' }[financialState?.status] || mode.name}</span>
        </div>
        <div className="money-mode-headline">
          <span className="money-mode-hero-label">{isRecovery ? 'Recovery gap' : isSetup ? 'Your next step' : 'Safe to Spend'}</span>
          {!isSetup && financialState?.nextPayday && <p>Until {financialState.nextPayday}</p>}
          <strong className={`money-mode-hero ${isSetup ? 'money-mode-hero--setup' : ''}`}>
            {isRecovery ? formatCurrency(mode.recoveryGap || 0) : isSetup ? 'A fresh start for your money.' : formatCurrency(mode.guiltFreeSpending || 0)}
          </strong>
          <p className="hero-action">{action}</p>
          {isSetup ? <a className="hero-setup-link" href="/payday-setup">Complete payday setup <ArrowUpRight size={18} /></a> :
            financialState && <PlanExplanation key={[financialState.currency, financialState.availableBalance, financialState.upcomingObligationsTotal, financialState.safetyBuffer, financialState.safeToSpend, financialState.aiNarrationAvailable].join('|')} state={financialState} />}
        </div>
        <div className="mode-metrics">
          <Metric label="Current balance" value={formatCurrency(mode.currentBalance)} />
          <Metric label={isRecovery ? 'Protected money needed' : 'Protected money'} value={formatCurrency(mode.protectedMoney)} />
          <Metric label="Next payday" value={nextPayday} />
        </div>
        {!isSetup && <div className="money-pressure-note"><span className="pressure-dot" aria-hidden="true" /><strong>{pressure?.level || 'Not Ready'} pressure</strong><span>{pressure?.reason || pressure?.action || 'Keep your plan up to date as your spending changes.'}</span></div>}
        {insights?.confidence?.checks?.length > 0 && (
          <details className="confidence-details">
            <summary>{insights.confidence.level} confidence · What’s behind this number?</summary>
            <ul>{insights.confidence.checks.map((check) => <li key={check.label}>{check.ok ? <CheckCircle2 size={14} /> : <Circle size={14} />}{check.label}</li>)}</ul>
            <p>Last synced: {formatSyncTime(insights?.demoBank?.lastSyncedAt || insights?.confidence?.lastUpdatedAt)}</p>
          </details>
        )}
        {isRecovery && <div className="priority-columns">
          <div><h3>Recovery Plan</h3><ul>{(mode.survivalPriorities || []).map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h3>Pause or reduce</h3><ul>{(mode.pauseOrReduce || []).map((item) => <li key={item}>{item}</li>)}</ul></div>
        </div>}
      </Card>

      <Card className="afford-card">
        <div className="afford-card__title"><span className="purchase-icon"><ShoppingBag size={23} /></span><span className="card-heading__eyebrow">Before you buy</span></div>
        <div><h2>Can I afford this?</h2><p>Try a purchase. See how it fits your plan.</p></div>
        <form onSubmit={submit} className="afford-form">
          <label className="purchase-amount">Purchase amount
            <span className="purchase-input">
            <input aria-label="Purchase amount" type="number" min="0.01" max="100000000" step="0.01" required disabled={checking || saving} value={form.amount} onChange={(event) => updateForm('amount', event.target.value)} placeholder="0.00" inputMode="decimal" />
              <span className="purchase-currency" aria-hidden="true">{financialState?.currency || 'AUD'}</span>
            </span>
          </label>
          <div className="afford-form__details">
            <label>Category<input maxLength={80} disabled={checking || saving} value={form.category} onChange={(event) => updateForm('category', event.target.value)} placeholder="e.g. Dining" /></label>
            <label>Description<input maxLength={120} disabled={checking || saving} value={form.description} onChange={(event) => updateForm('description', event.target.value)} placeholder="e.g. Lunch" /></label>
          </div>
          <label>Purchase date (defaults to today)<input type="date" disabled={checking || saving} min={financialState?.window?.from} max={financialState?.nextPayday} value={purchaseDate} onChange={event => { setPurchaseDate(event.target.value); setResult(null); setError(''); setSaved(''); }} /></label>
          <Button type="submit" icon={ArrowUpRight} disabled={isSetup || checking || saving}>{checking ? 'Checking…' : 'Check purchase'}</Button>
        </form>
        <p className="purchase-note">{isSetup ? 'Finish your payday setup to unlock purchase checks.' : 'A preview only. Nothing is added to your transactions.'}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="afford-result" role="status">{saved}</p>}
        {result && <div className="afford-result">
          <p role="status">{result.message}</p>
          {result.verdict && <>
            <dl className="purchase-breakdown">
              <div><dt>Before purchase</dt><dd>{formatCurrency(result.safeToSpendBefore)}</dd></div>
              <div><dt>Purchase</dt><dd>−{formatCurrency(form.amount)}</dd></div>
              <div><dt>After purchase</dt><dd>{formatCurrency(result.safeToSpendAfter)}</dd></div>
              <div><dt>Daily allowance after purchase</dt><dd>{result.dailyAfterCents == null ? 'Payday reached' : formatCurrency(result.dailyAfterCents / 100)}</dd></div>
            </dl>
            {!result.canLog && <p>Projection for {result.date} assumes just this purchase and your existing bills through payday. Daily allowance covers the {result.daysAfterPurchase} days from that date to payday.</p>}
            {result.canLog && <div className="purchase-save">
              {result.canAdjustBalance && <label className="checkbox-field"><input type="checkbox" checked={deductFromBalance} disabled={saving} onChange={event => setDeductFromBalance(event.target.checked)} /><span>Deduct this purchase from my entered balance</span></label>}
              <Button type="button" disabled={saving} onClick={logPurchase}>{saving ? 'Logging…' : 'Log this purchase'}</Button>
            </div>}
          </>}
        </div>}
      </Card>
    </section>
  );
}
function formatSyncTime(value) {
  if (!value) return 'Not synced';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not synced';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function Metric({ label, value }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}
