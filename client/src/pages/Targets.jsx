import { useState } from 'react';
import { CreditCard, Gauge, Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Modal from '../components/common/Modal';
import PageContainer from '../components/layout/PageContainer';
import { cash, dateLabel, moneyProps } from '../components/planning/display';
import { useFinance } from '../hooks/useFinance';
import api from '../services/api';
import '../styles/targets.css';

const sections = {
  budgets: { title: 'Monthly limits', label: 'limit', icon: Gauge },
  goals: { title: 'Savings goals', label: 'goal', icon: PiggyBank },
  debts: { title: 'Debts', label: 'debt', icon: CreditCard },
};
const categories = ['Groceries', 'Housing', 'Transport', 'Dining', 'Bills', 'Subscriptions', 'Health', 'Shopping', 'Insurance', 'Debt', 'Education', 'Other'];
const cents = amount => Math.round(amount * 100);
const sum = (rows, field) => rows.reduce((total, row) => total + cents(row[field]), 0) / 100;
const nameOf = row => row.category || row.name;

function Progress({ item, kind, spending }) {
  if (kind === 'debts') return <>
    <strong>{item.balance ? cash(item.balance) + ' remaining' : 'Paid off'}</strong>
    <p>{item.annualRate}% annual interest · {cash(item.minimumPayment)} minimum payment</p>
  </>;
  const limit = kind === 'budgets';
  const total = limit ? item.limit : item.target;
  const value = limit ? sum(spending.filter(row => row.category.toLowerCase() === item.category.toLowerCase()), 'amount') : item.current;
  const difference = (cents(total) - cents(value)) / 100;
  const over = limit && difference < 0;
  return <>
    <strong className={over ? 'targets-over' : ''}>
      {limit ? (over ? cash(-difference) + ' over limit' : cash(difference) + ' left')
        : (difference <= 0 ? 'Goal reached' : cash(difference) + ' to go')}
    </strong>
    <progress aria-label={nameOf(item)} max={total} value={Math.min(value, total)} className={over ? 'targets-over' : ''} />
    <p>{cash(value)} {limit ? 'spent' : 'saved'} of {cash(total)}</p>
    {!limit && item.monthly > 0 && <p>{cash(item.monthly)} planned per month</p>}
    {!limit && item.deadline && <p>Target date · {dateLabel(item.deadline, { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
  </>;
}

function Fields({ kind, item = {}, spending }) {
  const amount = (name, label, options = {}) => (
    <Input name={name} label={label} {...moneyProps} defaultValue={item[name] ?? ''} {...options} />
  );
  if (kind === 'budgets') return <>
    <Input label="Expense category" name="category" required maxLength={80} list="limit-categories" defaultValue={item.category} />
    <datalist id="limit-categories">
      {[...new Set([...spending.map(row => row.category), ...categories])].map(name => <option key={name} value={name} />)}
    </datalist>
    <p>Use the same category as your transactions.</p>
    {amount('limit', 'Monthly limit')}
  </>;
  return <>
    <Input name="name" label={kind === 'goals' ? 'Goal name' : 'Debt name'} required maxLength={100} defaultValue={item.name} />
    {kind === 'goals' ? <>
      {amount('target', 'Target amount')}
      {amount('current', 'Saved so far', { min: 0, defaultValue: item.current ?? 0 })}
      {amount('monthly', 'Monthly contribution (optional)', { required: false, min: 0 })}
      <Input type="date" label="Target date (optional)" name="deadline" defaultValue={item.deadline || ''} min="1900-01-01" max="2199-12-31" />
    </> : <>
      {amount('balance', 'Remaining balance', { min: 0 })}
      {amount('annualRate', 'Annual interest (%)', { min: 0, max: 100, step: '0.001' })}
      {amount('minimumPayment', 'Minimum payment', { min: 0 })}
    </>}
  </>;
}

function Editor({ action, onClose, spending, refresh, month }) {
  const { kind, item, remove } = action;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const label = sections[kind].label;
  const path = '/api/finance/' + kind + (item ? '/' + item.id : '');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of Object.keys(values)) {
      if (!['name', 'category', 'deadline'].includes(key)) values[key] = values[key] === '' ? null : Number(values[key]);
    }
    if (kind === 'goals') values.deadline ||= null;
    if (kind === 'budgets') values.month = item?.month || month;
    setBusy(true);
    setError('');
    try {
      if (remove) await api.delete(path);
      else if (item) await api.patch(path, values);
      else await api.post(path, values);
      await refresh();
      onClose(remove ? 'Deleted.' : 'Saved.');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to save. Check your details and try again.');
      setBusy(false);
    }
  }

  return <Modal open title={(remove ? 'Delete ' : item ? 'Edit ' : 'Add ') + label} onClose={() => !busy && onClose()}>
    <form className="stack-form targets-form" onSubmit={submit}>
      {remove ? <p>Delete <strong>{nameOf(item)}</strong>? Your transactions will stay in the ledger.</p>
        : <Fields kind={kind} item={item} spending={spending} />}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="targets-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onClose()}>Cancel</Button>
        <Button type="submit" variant={remove ? 'danger' : 'primary'} disabled={busy}>{remove ? 'Confirm deletion' : 'Save ' + label}</Button>
      </div>
    </form>
  </Modal>;
}

export default function Targets() {
  const { insights, refreshTransactions } = useFinance();
  const [action, setAction] = useState(null);
  const [message, setMessage] = useState('');
  const { spendingByCategory: spending = [], forecast, demoBank } = insights;
  const month = forecast.today.slice(0, 7) + '-01';
  const open = (kind, item, remove = false) => { setMessage(''); setAction({ kind, item, remove }); };
  const descriptions = {
    budgets: 'Compare posted expenses with limits for ' + dateLabel(month, { month: 'long', year: 'numeric' }) + '.',
    goals: 'Edit the amount saved when you make a contribution.',
    debts: 'Update the remaining balance from your latest statement.',
  };

  return <PageContainer title="Goals & limits" eyebrow="Progress" description="Track targets separately from your balance. Changes here never post transactions or reserve money before payday.">
    {demoBank?.connected ? <Card className="targets-section">
      <p><Link className="text-link" to="/connect-bank">Disconnect the demo bank</Link> to work on your personal goals and limits.</p>
    </Card> : <>
      {message && <p role="status" className="status-message">{message}</p>}
      <div className="targets-grid">
        {Object.entries(sections).map(([kind, { title, label, icon: Icon }]) => {
          const rows = insights[kind] || [];
          return <Card key={kind} className="targets-section" aria-label={title}>
            <h2><Icon size={20} />{title}</h2>
            <p>{descriptions[kind]}</p>
            <Button type="button" size="small" variant="secondary" icon={Plus} onClick={() => open(kind)}>Add {label}</Button>
            {rows.map(item => <article key={item.id}>
              <div className="targets-row">
                <h3>{nameOf(item)}</h3>
                <button className="icon-button" aria-label={'Edit ' + nameOf(item)} onClick={() => open(kind, item)}><Pencil size={16} /></button>
                <button className="icon-button" aria-label={'Delete ' + nameOf(item)} onClick={() => open(kind, item, true)}><Trash2 size={16} /></button>
              </div>
              <Progress item={item} kind={kind} spending={spending} />
            </article>)}
            {kind === 'debts' && <Link className="text-link" to="/protected-essentials">Plan a repayment in Protected Essentials →</Link>}
          </Card>;
        })}
      </div>
      {action && <Editor action={action} refresh={refreshTransactions} month={month} spending={spending}
        onClose={status => { setAction(null); setMessage(status || ''); }} />}
    </>}
  </PageContainer>;
}
