import AppLink from '../components/common/AppLink';
import Card from '../components/common/Card';
import PageContainer from '../components/layout/PageContainer';
import { Breakdown, DemoNotice } from '../components/planning/PlanSummary';
import ScheduleEditor from '../components/planning/ScheduleEditor';
import { cash, dateLabel } from '../components/planning/display';
import { useFinance } from '../hooks/useFinance';
import '../styles/planning.css';

export default function ProtectedEssentials() {
  const { insights, loading } = useFinance();
  const mode = insights?.moneyMode;
  const demo = insights?.demoBank?.connected;
  return (
    <PageContainer eyebrow="Essentials" title="Protected Essentials" description="Schedule unpaid costs and give each recurring bill its next due date.">
      {loading ? <p role="status">Loading your schedule…</p> : (
        <div className="plan-columns">
          {demo ? <DemoNotice /> : <ScheduleEditor kind="expense" />}
          <Card className="plan-card">
            <h2>Protected before payday</h2>
            <strong className="plan-amount">{mode?.status === 'setup' ? 'Pending' : cash(mode?.protectedMoney)}</strong>
            <p>Next payday · {dateLabel(mode?.nextPayday)}</p>
            {mode?.status === 'setup' && <p className="mode-guidance">{mode.holdReason || 'Complete Payday Setup to calculate your available balance.'}</p>}
            <Breakdown mode={mode} open />
            <AppLink className="text-link" href="/planner">Open your financial calendar →</AppLink>
          </Card>
        </div>
      )}
    </PageContainer>
  );
}
