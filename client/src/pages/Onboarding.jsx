import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';
import { budgetService } from '../services/budgetService';
import { sydneyDate, suggestedBuffer } from '../utils/payday';

const titles = ['How often are you paid?', 'When were you last paid?', 'Does your pay vary?', 'What pay can you count on?', 'What is your available balance?', 'What should stay untouched?', 'Which essentials come first?', 'Confirm your next payday'];
const frequencies = <><option value="WEEKLY">Weekly</option><option value="FORTNIGHTLY">Fortnightly</option><option value="MONTHLY">Monthly</option></>;
const billTemplate = (name = '', category = 'OTHER_ESSENTIAL', frequency = 'MONTHLY') => ({ name, category, frequency, amount: '', nextDueDate: sydneyDate(), classification: 'FIXED', currency: 'AUD', enabled: true });

export default function Onboarding() {
  const { financialState, loading, refreshTransactions } = useFinance();
  const navigate = useNavigate();
  const heading = useRef(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestion, setSuggestion] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [form, setForm] = useState({ incomeFrequency: 'WEEKLY', lastPayday: '', incomeVaries: false, expectedIncome: '', currentBalance: '', safetyBuffer: '', nextPayday: '', bills: [], noEssentialsConfirmed: false });
  const set = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const setBills = bills => setForm(previous => ({ ...previous, bills, noEssentialsConfirmed: false }));
  useEffect(() => { heading.current?.focus(); }, [step]);
  const updateBill = (index, key, value) => setForm(previous => ({ ...previous, bills: previous.bills.map((bill, position) => position === index ? { ...bill, [key]: value } : bill) }));

  async function advance(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (step === 4 && form.safetyBuffer === '') set('safetyBuffer', suggestedBuffer(form.expectedIncome));
    if (step === 6) {
      setBusy(true);
      try {
        const result = await budgetService.suggestPayday({ lastPayday: form.lastPayday, incomeFrequency: form.incomeFrequency, holidayPaydayRule: 'NEXT_BUSINESS_DAY' });
        setSuggestion(result);
        set('nextPayday', result.forecastDate.slice(0, 10));
      } catch {
        setSuggestion({ notice: 'We could not check the calendar. Enter and confirm your employer’s next pay date.' });
      } finally { setBusy(false); }
      setConfirmed(false);
    }
    if (step < titles.length - 1) { setStep(step + 1); return; }
    setBusy(true);
    try {
      await budgetService.completeOnboarding({ ...form, expectedIncome: Number(form.expectedIncome), currentBalance: Number(form.currentBalance), safetyBuffer: Number(form.safetyBuffer), paydayConfirmed: true,
        holidayPaydayRule: 'SAME_DATE', bills: form.bills.map(bill => ({ ...bill, amount: Number(bill.amount) })) });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Your plan could not be saved. Check the dates and amounts, then try again.');
      setBusy(false); return;
    }
    // The save succeeded even if refreshing fails. Never encourage a duplicate submission.
    await refreshTransactions().catch(() => {});
    navigate('/', { replace: true });
  }

  if (loading) return <PageContainer title="Loading your plan…" />;
  if (!financialState) return <PageContainer title="Plan unavailable"><p>Refresh before starting setup so we can protect any existing plan.</p></PageContainer>;
  if (financialState.balanceSource !== 'MISSING' || financialState.nextPayday) return <PageContainer title="Your plan is already started"><p>Keep your existing balance and bills. <Link to="/payday-setup">Edit Payday Setup</Link> or <Link to="/">open your dashboard</Link>.</p></PageContainer>;

  return <PageContainer eyebrow="A clear start" title="Your payday plan" description="Demo and manual data only. Not financial advice.">
    <Card className="onboarding-card">
      <div className="onboarding-progress"><span>Step {step + 1} of {titles.length}</span><progress aria-label="Setup progress" value={step + 1} max={titles.length} /></div>
      <h2 ref={heading} tabIndex={-1}>{titles[step]}</h2>
      <form className="settings-form" onSubmit={advance}>
        {step === 0 && <label>Pay frequency<select value={form.incomeFrequency} onChange={event => set('incomeFrequency', event.target.value)}>{frequencies}</select></label>}
        {step === 1 && <Input label="Last payday" type="date" max={sydneyDate()} required value={form.lastPayday} onChange={event => set('lastPayday', event.target.value)} />}
        {step === 2 && <label>Pay amount<select value={String(form.incomeVaries)} onChange={event => set('incomeVaries', event.target.value === 'true')}><option value="false">Usually the same</option><option value="true">It varies between paydays</option></select></label>}
        {step === 3 && <><Input label="Conservative expected pay" type="number" min="0" max="100000000" step="0.01" required value={form.expectedIncome} onChange={event => set('expectedIncome', event.target.value)} /><p>Use the low end if your pay varies. Expected income is never counted as money available today.</p></>}
        {step === 4 && <><Input label="Current balance" type="number" min="-100000000" max="100000000" step="0.01" required value={form.currentBalance} onChange={event => set('currentBalance', event.target.value)} /><p>Enter the available balance you checked today, excluding credit. We do not connect to your bank.</p></>}
        {step === 5 && <><Input label="Safety buffer" type="number" min="0" max="100000000" step="0.01" required value={form.safetyBuffer} onChange={event => set('safetyBuffer', event.target.value)} /><p>We suggested 10% of your conservative pay, rounded down to cents. This is an editable starting point, not financial advice.</p></>}
        {step === 6 && <>
          <p>Add bills you still need to pay. Recurring bills repeat across pay cycles. No amounts are assumed.</p>
          {!form.bills.length && <Button type="button" variant="secondary" onClick={() => setBills([billTemplate('Rent', 'HOUSING', 'WEEKLY'), billTemplate('Groceries', 'GROCERIES', 'WEEKLY'), billTemplate('Phone', 'UTILITIES'), billTemplate('Transport', 'TRANSPORT', 'WEEKLY')])}>Common student expenses</Button>}
          {form.bills.map((bill, index) => <fieldset className="onboarding-bill" key={index}>
            <legend>Essential {index + 1}</legend>
            <Input label="Bill name" minLength="2" maxLength="120" required value={bill.name} onChange={event => updateBill(index, 'name', event.target.value)} />
            <div className="form-grid"><Input label="Bill amount" type="number" min="0.01" max="100000000" step="0.01" required value={bill.amount} onChange={event => updateBill(index, 'amount', event.target.value)} />
              <label>Bill frequency<select value={bill.frequency} onChange={event => updateBill(index, 'frequency', event.target.value)}>{frequencies}<option value="ONE_TIME">One time</option></select></label></div>
            <Input label="Next due date" type="date" required value={bill.nextDueDate} onChange={event => updateBill(index, 'nextDueDate', event.target.value)} />
            <Button type="button" size="small" variant="ghost" onClick={() => set('bills', form.bills.filter((_, position) => position !== index))}>Remove essential {index + 1}</Button>
          </fieldset>)}
          <Button type="button" variant="secondary" disabled={form.bills.length >= 20} onClick={() => setBills([...form.bills, billTemplate()])}>Add a bill</Button>
          {!form.bills.length && <>
            <label className="checkbox-field"><input type="checkbox" checked={form.noEssentialsConfirmed} onChange={event => set('noEssentialsConfirmed', event.target.checked)} /><span>I have no essential bills to protect.</span></label>
            <small>Unsure? Continue and review your bills later. Your spending guidance will wait until you confirm.</small>
          </>}
        </>}
        {step === 7 && <>
          <p>{suggestion?.notice}</p>
          {suggestion?.holiday && <p className="data-warning">Scheduled pay falls on {suggestion.holiday}. We suggested the next business day; edit it if your employer pays earlier.</p>}
          <Input label="Next payday" type="date" min={sydneyDate()} required value={form.nextPayday} onChange={event => { set('nextPayday', event.target.value); setConfirmed(false); }} />
          <label className="checkbox-field"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I have checked this payday and reviewed my balance and bills.</span></label>
          <p>Nothing is saved until you create your plan. You can edit these details later.</p>
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="onboarding-actions">
          {step > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => { setStep(step - 1); setError(''); }}>Back</Button>}
          <Button type="submit" disabled={busy || (step === 7 && !confirmed)}>{busy ? 'Please wait…' : step === 7 ? 'Create my plan' : 'Continue'}</Button>
        </div>
      </form>
    </Card>
  </PageContainer>;
}
