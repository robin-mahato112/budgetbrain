import AppLink from '../components/common/AppLink';
import PageContainer from '../components/layout/PageContainer';
import Card from '../components/common/Card';
import ScheduleEditor from '../components/planning/ScheduleEditor';
import Forecast from '../components/planning/Forecast';
import { Alerts, Breakdown, DemoNotice } from '../components/planning/PlanSummary';
import { cash, dateLabel } from '../components/planning/display';
import { useFinance } from '../hooks/useFinance';
import '../styles/planning.css';

export default function Planner() {
  const { insights, loading, error } = useFinance();
  const { forecast, preferences, moneyMode, demoBank, subscriptions = [] } = insights || {};
  return (
    <PageContainer eyebrow="Cash flow" title="Planner" description={`Explore the next 30 days in ${preferences?.timezone || 'your local time'}. Amounts are in ${preferences?.currency || 'AUD'}.`}>
      {loading && <p role="status">Loading your forecast…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {insights && (
        <div className="plan-stack">
          <Alerts alerts={insights.alerts} />
          <Forecast forecast={forecast} hasBalance={moneyMode?.hasBalance} weekStart={preferences?.weekStart} />
          <div className="plan-columns">
            {demoBank?.connected ? <DemoNotice /> : <ScheduleEditor kind="shift" />}
            <div className="plan-stack">
              <Card className="plan-card">
                <h2>Possible subscriptions</h2>
                <p>Repeated transactions are suggestions. Review each before adding it to your schedule.</p>
                {subscriptions.length === 0 && <p>No recurring charges detected yet.</p>}
                {subscriptions.map((item) => (
                  <div className="plan-row plan-item" key={JSON.stringify([item.merchant, item.frequency, item.amount])}>
                    <div><strong>{item.merchant}</strong><p>{item.frequency} · Next estimate {dateLabel(item.nextDate)}</p></div>
                    <strong>{cash(item.amount)}</strong>
                  </div>
                ))}
                {!demoBank?.connected && <AppLink className="text-link" href="/protected-essentials">Manage your costs →</AppLink>}
              </Card>
              <Card className="plan-card">
                <h2>Before payday</h2>
                {moneyMode?.status === 'setup' ? <p>{moneyMode.holdReason || 'Complete your payday and cost setup.'}</p> : <Breakdown mode={moneyMode} open />}
                <AppLink className="text-link" href="/payday-setup">Review income dates →</AppLink>
              </Card>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
