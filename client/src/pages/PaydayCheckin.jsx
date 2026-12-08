import { useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';
import { budgetService } from '../services/budgetService';
import { sydneyDate } from '../utils/payday';

export default function PaydayCheckin() {
  const { financialState: state, loading, refreshTransactions } = useFinance();
  const [form, setForm] = useState({ actualIncome: '', currentBalance: '', receivedDate: sydneyDate(), nextPayday: '' });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const field = key => event => setForm(previous => ({ ...previous, [key]: event.target.value }));
  const submit = async event => {
    event.preventDefault(); if (busy || saved) return;
    setBusy(true); setError('');
    try {
      await budgetService.confirmPayday({ ...form, actualIncome: Number(form.actualIncome), currentBalance: Number(form.currentBalance), paydayConfirmed: true, planRevision: state.planRevision });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Check-in could not be saved. Review the dates and amounts.');
      setBusy(false); return;
    }
    setSaved(true);
    await refreshTransactions().catch(() => {});
    setBusy(false);
  };
  return <PageContainer eyebrow="Close the cycle" title="Payday check-in" description="Only confirm money that has actually arrived.">
    <Card className="onboarding-card">
      {saved ? <><h2>New cycle confirmed</h2><p>Your entered balance is the new snapshot. Received pay was not added a second time.</p><Link to="/">View updated dashboard</Link></>
        : loading ? <p>Loading your plan…</p> : !state?.nextPayday ? <p><Link to="/onboarding">Create a payday plan first</Link>.</p>
          : <form className="settings-form" onSubmit={submit}>
            <h2>Has your pay arrived?</h2><p>Current payday: {state.nextPayday}. If pay is late, <Link to="/payday-setup">update its expected date</Link> instead of confirming receipt.</p>
            <Input label="Pay received on" type="date" max={sydneyDate()} required value={form.receivedDate} onChange={field('receivedDate')} />
            <Input label="Actual pay received" type="number" min="0" max="100000000" step="0.01" required value={form.actualIncome} onChange={field('actualIncome')} />
            <Input label="Balance after pay arrived" type="number" min="-100000000" max="100000000" step="0.01" required value={form.currentBalance} onChange={field('currentBalance')} />
            <small>Include the pay in this balance yourself. We save exactly this amount, not balance plus pay.</small>
            <Input label="Confirmed next payday" type="date" min={sydneyDate()} required value={form.nextPayday} onChange={field('nextPayday')} />
            <small>Check weekends and public holidays with your employer. The next payday must be after today and the previous payday.</small>
            {state.incomeVaries && <p>Because your income varies, the next estimate is the lower of your existing conservative estimate and the actual pay received. It does not increase today's spending money.</p>}
            <label className="checkbox-field"><input type="checkbox" required /><span>Pay has arrived, my balance includes it, and I have confirmed the next payday.</span></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <Button type="submit" disabled={busy || !state.planRevision}>{busy ? 'Saving…' : 'Confirm pay received'}</Button>
          </form>}
    </Card>
  </PageContainer>;
}
