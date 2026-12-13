import { useRef, useState } from 'react';
import { CalendarCheck, CalendarX, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import Button from '../common/Button';
import Card from '../common/Card';
import Input from '../common/Input';
import { useFinance } from '../../hooks/useFinance';
import { cadences, cash, dateLabel, moneyProps, offsetDay } from './display';
import './ShiftStatus.css';

const categories = ['Housing', 'Groceries', 'Transport', 'Bills', 'Insurance', 'Debt', 'Subscriptions', 'Emergency', 'Other essentials'];
const settings = {
  expense: { title: 'Protected costs', name: 'cost', add: 'Save protected essential', paid: 'Mark paid', date: 'Next due date' },
  income: { title: 'Additional income', name: 'income', add: 'Save income', paid: 'Mark received', date: 'Next payment date' },
  shift: { title: 'Shift calculator', name: 'shift', add: 'Save shift', paid: 'Mark received', date: 'Pay date' },
};

function shiftPay(entry) {
  // Inputs allow at most two decimals. Multiply the scaled integers and round the total only once.
  const scaled = (value) => Math.round(Number(value) * 100);
  const cents = Math.round((scaled(entry.hours) * scaled(entry.hourlyRate) * scaled(entry.multiplier)) / 10000);
  return cents / 100;
}

function createForm(kind, today, entry = {}) {
  const common = { name: entry.name || '', date: entry.date?.slice(0, 10) || today || '' };
  if (kind === 'shift') {
    return {
      ...common, hours: entry.hours ?? '', hourlyRate: entry.hourlyRate ?? '',
      multiplier: entry.multiplier ?? 1, confirmed: entry.confirmed ?? false,
    };
  }
  return {
    ...common, amount: entry.amount ?? '', frequency: entry.frequency || 'one-time',
    category: kind === 'expense' ? (entry.category || 'Housing') : 'Income',
    essential: kind === 'expense' && (entry.essential ?? true),
    confirmed: kind === 'expense' || (entry.confirmed ?? false),
  };
}

function SubscriptionSuggestions({ suggestions, entries, onReview, disabled }) {
  const candidates = suggestions.filter((suggestion) => !entries.some((entry) =>
    entry.name.toLowerCase() === suggestion.merchant.toLowerCase() && entry.amount === suggestion.amount
      && entry.frequency === suggestion.frequency && entry.category === 'Subscriptions'));
  return (
    <section className="plan-items" aria-label="Detected subscriptions">
      <h3>Possible subscriptions</h3>
      <p>{candidates.length ? 'Review these repeated charges before adding them to your plan.' : 'No additional recurring charges detected.'}</p>
      {candidates.map((item) => (
        <div key={JSON.stringify([item.merchant, item.frequency, item.amount])} className="plan-row plan-item">
          <div>
            <strong>{item.merchant} · {cash(item.amount)}</strong>
            <p>{item.frequency} · Estimated next charge {dateLabel(item.nextDate)}</p>
          </div>
          <Button size="small" type="button" variant="secondary" onClick={() => onReview(item)} disabled={disabled}>Review</Button>
        </div>
      ))}
    </section>
  );
}

export default function ScheduleEditor({ kind }) {
  const finance = useFinance();
  const { insights } = finance;
  const { title, name, add, paid, date } = settings[kind];
  const isShift = kind === 'shift';
  const isExpense = kind === 'expense';
  const today = insights?.forecast?.today;
  const linked = insights?.linkedBalance != null;
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(() => createForm(kind, today));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const formRef = useRef(null);
  const entries = (isShift ? [...(insights?.shifts || [])] : (insights?.schedules || []).filter((row) => row.type === kind))
    .sort((a, b) => a.date.localeCompare(b.date));
  const original = isShift && editing ? entries.find((item) => item.id === editing) : null;
  const pay = isShift ? shiftPay(form) : 0;
  const payChange = original && pay > 0 ? (Math.round(pay * 100) - Math.round(shiftPay(original) * 100)) / 100 : 0;
  const change = (key) => (event) => {
    const { type, checked, value } = event.target;
    setForm({ ...form, [key]: type === 'checkbox' ? checked : value });
    setFeedback(null);
  };

  function fill(entry, focus = true) {
    setForm(createForm(kind, today, entry));
    setEditing(entry?.id || null);
    setFeedback(null);
    if (focus) formRef.current?.querySelector('input')?.focus();
  }

  async function apply(action, success, reset) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await action();
      if (!result.ok) {
        setFeedback({ error: true, message: result.message || 'Could not update the plan.' });
        return;
      }
      if (reset) fill(undefined, false);
      setFeedback({ message: result.message || success });
    } catch {
      setFeedback({ error: true, message: 'Could not update the plan. Refresh to check the latest entries.' });
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (form.name.trim().length < 2 || form.name.trim().length > 100) {
      setFeedback({ error: true, message: 'Enter a name with 2 to 100 characters.' });
      return;
    }
    const payload = { ...form, name: form.name.trim(), ...(editing ? { id: editing } : {}) };
    if (isShift) {
      if (pay < 0.01) {
        setFeedback({ error: true, message: 'The total pay must be at least one cent.' });
        return;
      }
      const shift = { ...payload, hours: Number(form.hours), hourlyRate: Number(form.hourlyRate), multiplier: Number(form.multiplier) };
      const message = original && shift.hours < original.hours
        ? `Shift shortened to ${shift.hours} h. New gross pay ${cash(pay)}.`
        : 'Shift saved to your forecast.';
      apply(() => finance.saveShift(shift), message, true);
    } else {
      const item = { ...payload, type: kind, amount: Number(form.amount) };
      apply(() => finance.saveSchedule(item), isExpense ? 'Scheduled cost saved.' : 'Income schedule saved.', true);
    }
  }

  function changeShiftStatus(item) {
    const message = item.cancelled
      ? `${item.name} restored as ${item.confirmed ? 'confirmed' : 'estimated'} income.`
      : `${item.name} cancelled. You can restore it below.`;
    apply(() => finance.setShiftCancelled(item, !item.cancelled), message, editing === item.id);
  }

  function settle(item) {
    const warning = linked ? 'This updates the schedule only. Your linked bank supplies the transaction.'
      : 'This adds a transaction today. Check that you haven’t already recorded it.';
    if (!window.confirm(`${paid} for ${item.name} (${cash(isShift ? shiftPay(item) : item.amount)})? ${warning}`)) return;
    apply(() => isShift ? finance.settleShift(item.id) : finance.settleSchedule(item.id),
      linked ? 'Schedule updated.' : 'Payment recorded.', editing === item.id);
  }

  function remove(item) {
    if (!window.confirm(`Remove ${item.name} and its future occurrences? Past payments will stay in your history.`)) return;
    apply(() => isShift ? finance.deleteShift(item.id) : finance.deleteSchedule(item.id), 'Removed from your plan.', editing === item.id);
  }

  return (
    <Card className="plan-card">
      <div>
        <h2>{title}</h2>
        <p>{isShift ? 'Estimate earnings after unpaid breaks. Use your hourly rate and any penalty multiplier. The result is before deductions. Only confirm the amount you expect to reach your account.'
          : isExpense ? 'Reserve upcoming rent, bills and other essentials. Mark a cost paid when money leaves your account.'
            : 'Plan other deposits, such as a second job. Leave out amounts already in your main pay or shift list.'}</p>
      </div>
      <form className="stack-form" ref={formRef} onSubmit={submit}>
        {editing && <h3>Editing {name}</h3>}
        <div className="form-grid">
          <Input label={isShift ? 'Shift name' : isExpense ? 'Name' : 'Income source'} required minLength={2} maxLength={100}
            value={form.name} onChange={change('name')} placeholder={isExpense ? 'Rent' : isShift ? 'Sunday shift' : 'Tutoring'} />
          <Input label={date} type="date" required min={offsetDay(today, -366)} max={offsetDay(today, 366)}
            value={form.date} onChange={change('date')} />
          {isShift ? (
            <>
              <Input label="Paid hours" {...moneyProps} max="24" value={form.hours} onChange={change('hours')} placeholder="7.5" />
              <Input label="Hourly rate" {...moneyProps} max="100000" value={form.hourlyRate} onChange={change('hourlyRate')} placeholder="30" />
              <Input label="Rate multiplier" {...moneyProps} max="10" value={form.multiplier} onChange={change('multiplier')} />
              <output className="plan-pay-preview">
                Estimated gross pay <strong>{cash(pay)}</strong>
                {payChange !== 0 && <span>{cash(Math.abs(payChange))} {payChange < 0 ? 'less' : 'more'} than planned</span>}
              </output>
            </>
          ) : (
            <>
              <Input label={isExpense ? 'Amount' : 'Income amount'} {...moneyProps} value={form.amount} onChange={change('amount')} />
              <label className="field"><span className="field__label">Frequency</span>
                <select className="input" value={form.frequency} onChange={change('frequency')}>
                  <option value="one-time">One-time</option>
                  {cadences.map((key) => <option key={key} value={key}>{key[0].toUpperCase() + key.slice(1)}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
        {original && (
          <div className="plan-actions">
            <p>Short shift? Adjust paid hours before saving.</p>
            <Button type="button" size="small" variant="secondary" disabled={busy || Number(form.hours) <= 1}
              onClick={() => {
                setForm({ ...form, hours: (Math.round(Number(form.hours) * 100) - 100) / 100 });
                setFeedback(null);
              }}>1 hour less</Button>
          </div>
        )}
        {isExpense ? (
          <>
            <label className="field"><span className="field__label">Category</span>
              <select className="input" value={form.category} onChange={change('category')}>
                {categories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label className="checkbox-field"><input type="checkbox" checked={form.essential} onChange={change('essential')} />
              Protect this amount before payday. Unchecked costs appear in your forecast only.
            </label>
          </>
        ) : (
          <label className="checkbox-field"><input type="checkbox" checked={form.confirmed} onChange={change('confirmed')} />
            This payment amount and date are confirmed. Include it in the available amount if due before payday.
          </label>
        )}
        <div className="plan-actions">
          <Button type="submit" icon={editing ? Pencil : Plus} disabled={busy}>{editing ? 'Save changes' : add}</Button>
          {editing && <Button type="button" variant="ghost" disabled={busy} onClick={() => fill(undefined)}>Cancel</Button>}
        </div>
      </form>
      {feedback && <p className={feedback.error ? 'form-error' : 'mode-guidance'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
      <section className="plan-items">
        <h3>{isShift ? 'Upcoming shift pay' : isExpense ? 'Payment schedule' : 'Income schedule'}</h3>
        {!entries.length && <p>Nothing scheduled yet.</p>}
        {entries.map((item) => (
          <div className={item.cancelled ? 'plan-item shift-cancelled' : 'plan-item'} key={item.id}>
            <div className="plan-row">
              <strong>{item.name}</strong>
              <strong>{cash(isShift ? shiftPay(item) : item.amount)}</strong>
            </div>
            <p>{dateLabel(item.date)} · {isShift ? `${item.hours} h × ${cash(item.hourlyRate)} × ${item.multiplier}` : item.frequency} · {isExpense ? (item.essential ? 'Protected' : 'Optional') : item.cancelled ? 'Cancelled · excluded from forecast' : item.confirmed ? 'Confirmed' : 'Estimated'}</p>
            <div className="plan-actions">
              {!item.cancelled && <>
                <Button type="button" size="small" variant="secondary" icon={CalendarCheck} disabled={busy} onClick={() => settle(item)}>{paid}</Button>
                <Button type="button" size="small" variant="ghost" icon={Pencil} aria-label={`Edit ${item.name}`} disabled={busy} onClick={() => fill(item)}>{isShift ? 'Edit shift' : 'Edit'}</Button>
              </>}
              {isShift && (
                <Button type="button" size="small" variant={item.cancelled ? 'secondary' : 'ghost'}
                  icon={item.cancelled ? RotateCcw : CalendarX} disabled={busy} onClick={() => changeShiftStatus(item)}>
                  {item.cancelled ? 'Restore shift' : 'Cancel shift'}
                </Button>
              )}
              <Button type="button" size="small" variant="ghost" icon={Trash2} aria-label={`Delete ${item.name}`} disabled={busy} onClick={() => remove(item)}>Delete</Button>
            </div>
          </div>
        ))}
      </section>
      {isExpense && (
        <SubscriptionSuggestions suggestions={insights?.subscriptions || []} entries={entries} disabled={busy}
          onReview={(item) => fill({ ...item, name: item.merchant, date: item.nextDate, category: 'Subscriptions', essential: false })} />
      )}
    </Card>
  );
}
