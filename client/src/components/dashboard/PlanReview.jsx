import { Link } from 'react-router-dom';
import { useFinance } from '../../hooks/useFinance';

export default function PlanReview() {
  const { financialState: state } = useFinance();
  if (!state) return null;
  if (state.balanceSource === 'MISSING' && !state.nextPayday) return <aside className="plan-review"><div><strong>Start with a clear payday plan</strong><p>A few questions, then an explained spending number.</p></div><Link to="/onboarding">Start guided setup</Link></aside>;
  const freshness = state.balanceFreshness;
  const checkinDue = state.daysUntilPayday !== null && state.daysUntilPayday <= 2;
  if (!freshness?.stale && !checkinDue) return null;
  return <aside className="plan-review" aria-label="Plan review">
    <div><strong>{checkinDue ? 'Payday arrived?' : 'Check your balance snapshot'}</strong>
      {freshness?.stale && <p>{freshness.ageDays === null ? 'Your balance update date is unknown.' : `Your balance was last updated ${freshness.ageDays} days ago.`} Update it for a current estimate.</p>}
      {checkinDue && <p>Confirm pay only after it arrives. Recurring bills will be counted in the new cycle.</p>}
    </div><div className="plan-review__links"><Link to="/payday-setup">Update balance</Link>{checkinDue && <Link to="/payday-check-in">Check in</Link>}</div>
  </aside>;
}
