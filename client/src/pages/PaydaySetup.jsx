import { useState } from 'react';
import { CalendarCheck, Save } from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import SmartEntryPanel from '../components/dashboard/SmartEntryPanel';
import PageContainer from '../components/layout/PageContainer';
import ScheduleEditor from '../components/planning/ScheduleEditor';
import { DemoNotice } from '../components/planning/PlanSummary';
import { cadences, cash, dateLabel, moneyProps, nextWeekday, offsetDay } from '../components/planning/display';
import { useFinance } from '../hooks/useFinance';
import '../styles/planning.css';

function PaydayForm() {
  const { insights, savePlan, settlePayday } = useFinance();
  const { plan, moneyMode, forecast, preferences, linkedBalance } = insights || {};
  const today = forecast?.today;
  const due = plan?.nextPayday?.slice(0, 10);
  const rolledDate = moneyMode?.nextPayday?.slice(0, 10);
  const linked = linkedBalance != null;
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const form = {
    balance: linked ? linkedBalance : plan ? (moneyMode?.currentBalance ?? plan.balance) : '',
    nextPayday: (due && due < today ? rolledDate : due) || nextWeekday(today, preferences?.defaultPayday),
    payAmount: plan?.payAmount ?? '',
    frequency: plan?.frequency || preferences?.paydayCadence || 'weekly',
    confidence: plan?.confidence || 'expected',
    ...edits,
  };

  const change = (key) => (event) => {
    setEdits({ ...edits, [key]: event.target.value });
    setFeedback(null);
  };

  async function save(event) {
    event.preventDefault();
    const settle = event.nativeEvent?.submitter?.name === 'received';
    if (busy) return;
    if (settle && !window.confirm(linked
      ? 'Advance your payday? Your linked bank supplies the deposit.'
      : `Record ${cash(plan.payAmount)} as received today and advance your pay date? Check that the deposit is not already in your balance.`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = settle ? await settlePayday() : await savePlan({
        ...form, balance: Number(form.balance), payAmount: Number(form.payAmount),
      });
      if (result.ok) {
        setEdits({});
        setFeedback({ message: result.message || (settle ? 'Payday updated.' : 'Payday setup saved. Your forecast is up to date.') });
      } else {
        setFeedback({ error: true, message: result.message || 'Could not save payday setup.' });
      }
    } catch {
      setFeedback({ error: true, message: 'Could not update your payday. Refresh to check the latest details.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="plan-card">
      <div>
        <h2>Payday basics</h2>
        <p>{linked ? 'Your linked account supplies the balance.' : 'Use the balance in your account now, including payments that have cleared.'} Saving a schedule does not post income.</p>
      </div>
      <form className="stack-form" onSubmit={save}>
        <div className="form-grid">
          <Input label="Current balance" {...moneyProps} min="-100000000" readOnly={linked} value={form.balance} onChange={change('balance')} placeholder="900" />
          <Input label="Next payday" type="date" required min={today} max={offsetDay(today, 366)}
            value={form.nextPayday} onChange={change('nextPayday')} />
          <Input label="Expected pay amount" {...moneyProps} min="0" value={form.payAmount} onChange={change('payAmount')} placeholder="1400" />
          <label className="field"><span className="field__label">Income frequency</span>
            <select className="input" value={form.frequency} onChange={change('frequency')}>
              {cadences.map((key) => <option key={key} value={key}>{key[0].toUpperCase() + key.slice(1)}</option>)}
            </select>
          </label>
        </div>
        <label className="field"><span className="field__label">Income confidence</span>
          <select className="input" value={form.confidence} onChange={change('confidence')}>
            <option value="confirmed">Confirmed</option>
            <option value="expected">Expected</option>
            <option value="uncertain">Uncertain</option>
          </select>
        </label>
        <p>Pay arriving on payday is excluded from your spending allowance before that date. Only confirmed pay counts in the main forecast.</p>
        <Button type="submit" icon={Save} disabled={busy}>Save payday setup</Button>
        {due && due <= today && Number(plan?.payAmount) > 0 && (
          <div className="plan-day-detail">
            <p>Pay of {cash(plan.payAmount)} was due {dateLabel(due)}. Mark it received before editing the schedule, or reconcile the balance and save a new date if you already recorded it.</p>
            <Button type="submit" name="received" formNoValidate variant="secondary" icon={CalendarCheck} disabled={busy || Object.keys(edits).length > 0}>Mark pay received</Button>
            {Object.keys(edits).length > 0 && <Button type="button" variant="ghost" onClick={() => setEdits({})}>Discard changes</Button>}
          </div>
        )}
      </form>
      {feedback && <p className={feedback.error ? 'form-error' : 'mode-guidance'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </Card>
  );
}

export default function PaydaySetup() {
  const { insights, loading } = useFinance();
  return (
    <PageContainer eyebrow="Payday" title="Payday Setup" description="Use take-home amounts and the dates money reaches your account.">
      {loading ? <p role="status">Loading your schedule…</p> : insights?.demoBank?.connected ? <DemoNotice /> : (
        <div className="plan-columns">
          <div className="plan-stack">
            <PaydayForm />
            <SmartEntryPanel initialKind="payslip" />
          </div>
          <ScheduleEditor kind="income" />
        </div>
      )}
    </PageContainer>
  );
}
