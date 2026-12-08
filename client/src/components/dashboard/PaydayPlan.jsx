import { ArrowUpRight, CalendarDays, Check, Circle, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFinance } from '../../hooks/useFinance';
import { formatCurrency } from '../../utils/formatCurrency';
import Card from '../common/Card';
import Button from '../common/Button';

export default function PaydayPlan() {
  const { financialState: state, loading, error, refreshTransactions } = useFinance();
  if (loading) return <Card className="plan-placeholder"><p role="status">Loading your payday plan…</p></Card>;
  if (!state) return error ? <Card className="plan-placeholder"><p>Your plan is temporarily unavailable.</p><Button type="button" onClick={() => refreshTransactions().catch(() => {})}>Retry loading plan</Button></Card> : null;
  const format = (value) => formatCurrency(value, { decimals: 2, currency: state.currency });
  const outstanding = state.readiness.checks.filter((item) => !item.ok);
  const total = Math.max(0, state.upcomingObligationsTotal) + Math.max(0, state.safetyBuffer) + Math.max(0, state.safeToSpend);
  const share = (amount) => total ? `${Math.max(0, amount) / total * 100}%` : '0%';

  return <section className="payday-plan" aria-label="Your payday plan">
    {outstanding.length > 0 && <Card className="payday-plan__setup">
      <div className="setup-heading"><span className="setup-heading__icon"><ShieldCheck size={24} /></span><div><span className="card-heading__eyebrow">A little setup. A clearer picture.</span><h2>Let's get your plan ready</h2><p>Complete these details to unlock your spending estimate.</p></div></div>
      <ul>{state.readiness.checks.map((item) => <li key={item.id} className={item.ok ? 'setup-step--done' : ''}>{item.ok ? <><Check size={16} /><span>{item.label}</span></> : <Link to={item.href}><Circle size={16} /><span>{item.label}</span><ArrowUpRight size={16} /></Link>}</li>)}</ul>
    </Card>}
    <Card className="payday-plan__breakdown">
      <div className="card-heading"><div><span className="card-heading__eyebrow">The breakdown · {state.currency}</span><h2>Where your balance goes</h2></div><Link to="/payday-setup" aria-label="Update balance">Update balance <ArrowUpRight size={15} /></Link></div>
      {state.readiness.ready && state.safeToSpend >= 0 && total > 0 && <div className="balance-allocation" aria-hidden="true"><span style={{ width: share(state.upcomingObligationsTotal) }} /><span style={{ width: share(state.safetyBuffer) }} /><span style={{ width: share(state.safeToSpend) }} /></div>}
      <dl className="payday-plan__numbers">
        <div><dt>Current balance</dt><dd>{format(state.availableBalance)}</dd></div>
        <div><dt><i className="allocation-key allocation-key--costs" />Protected costs</dt><dd>−{format(state.upcomingObligationsTotal)}</dd></div>
        <div><dt><i className="allocation-key allocation-key--buffer" />Safety buffer</dt><dd>−{format(state.safetyBuffer)}</dd></div>
        <div><dt><i className="allocation-key allocation-key--remaining" />{state.safeToSpend < 0 ? 'Projected shortfall' : 'Remaining before payday'}</dt><dd>{state.readiness.ready ? format(state.safeToSpend) : 'Setup needed'}</dd></div>
      </dl>
      {state.readiness.ready && state.dailySafeToSpend !== null && <p className="payday-plan__daily"><strong>{format(state.dailySafeToSpend)} / day</strong><span>Across {state.daysUntilPayday} days, based on your entered balance.</span></p>}
      <details><summary>Assumptions behind this estimate</summary><ul>{state.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></details>
      <details className="calculation-audit">
        <summary>Inspect every counted and excluded expense</summary>
        <p>Dates use {state.calculationTimezone || 'Australia/Sydney'}. Payments on payday are included. Expected income is not added to today's balance.</p>
        <h3>Counted in protected costs</h3>
        <ul>{state.upcomingObligations.map((bill) => <li key={bill.id}>{bill.name} · {bill.dueDate.slice(0, 10)} · {format(bill.amount)}{bill.estimatedDate ? ' (estimated date)' : ''}</li>)}</ul>
        {!state.upcomingObligations.length && <p>No expenses counted in this window.</p>}
        <h3>Excluded from this calculation</h3>
        <ul>{(state.excludedObligations || []).map((bill, index) => <li key={`${bill.source}:${bill.id}:${index}`}>{bill.name} · {format(bill.amount)} — {bill.reason}</li>)}</ul>
        {!state.excludedObligations?.length && <p>No excluded expenses.</p>}
      </details>
    </Card>
    <Card className="payday-plan__bills">
      <div className="card-heading"><div><span className="card-heading__eyebrow">Already in your plan</span><h2>Upcoming protected costs</h2></div><Link to="/protected-essentials">Review costs <ArrowUpRight size={15} /></Link></div>
      {state.upcomingObligations.length ? <ol className="payday-plan__timeline">{state.upcomingObligations.slice(0, 4).map((bill) => {
        const date = new Date(`${bill.dueDate.slice(0, 10)}T12:00:00`);
        return <li key={bill.id}><time className="bill-date" dateTime={bill.dueDate}><span>{date.toLocaleDateString('en', { month: 'short' })}</span><strong>{date.getDate()}</strong></time><div className="bill-description"><strong>{bill.name}</strong><small>{bill.estimatedDate ? 'Estimated date' : 'Protected payment'}</small></div><span>{format(bill.amount)}</span></li>;
      })}</ol> : <div className="bills-empty"><CalendarDays size={28} /><strong>{state.readiness.ready ? 'No payments due in this window' : 'Your bills will appear here'}</strong><p>{state.readiness.ready ? 'Your protected costs are accounted for.' : 'Finish your setup to see what’s due before payday.'}</p></div>}
      {state.upcomingObligations.length > 4 && <Link className="more-payments" to="/protected-essentials">View {state.upcomingObligations.length - 4} more payments included in your total <ArrowUpRight size={15} /></Link>}
      {state.recurringNeedsReview.length > 0 && <p className="payday-plan__review"><Link to="/protected-essentials">Review {state.recurringNeedsReview.length} recurring {state.recurringNeedsReview.length === 1 ? 'payment' : 'payments'} <ArrowUpRight size={15} /></Link><span>Not protected yet</span></p>}
    </Card>
  </section>;
}
