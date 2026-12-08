import MoneyModePanel from '../components/dashboard/MoneyModePanel';
import PaydayPlan from '../components/dashboard/PaydayPlan';
import RecentTransactions from '../components/dashboard/RecentTransactions';
import SmartEntryPanel from '../components/dashboard/SmartEntryPanel';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';
import PlanReview from '../components/dashboard/PlanReview';

export default function Dashboard() {
  const { error } = useFinance();
  return (
    <PageContainer
      eyebrow="Your money, in focus"
      title="Big picture. Clear next move."
      description="Essentials first. Know what's left before your next payday."
    >
      {error && <p className="data-warning" role="status">{error}</p>}
      <PlanReview />
      <MoneyModePanel />
      <PaydayPlan />
      <div className="dashboard-activity">
          <RecentTransactions />
          <SmartEntryPanel />
      </div>
    </PageContainer>
  );
}
