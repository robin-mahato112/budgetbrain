import { Link } from 'react-router-dom';
import { Sparkles, Plus } from 'lucide-react';
import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import MoneyModePanel from '../components/dashboard/MoneyModePanel';
import Runway from '../components/planning/Runway';
import InsightCards from '../components/dashboard/InsightCards';
import InsightCharts from '../components/dashboard/InsightCharts';
import RecentTransactions from '../components/dashboard/RecentTransactions';
import DemoBankPanel from '../components/dashboard/DemoBankPanel';
import MiniGuardPreview from '../components/dashboard/MiniGuardPreview';
import SmartEntryPanel from '../components/dashboard/SmartEntryPanel';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';

export default function Dashboard() {
  const { error } = useFinance();
  const { local, user } = useContext(AuthContext) || {};
  const sample = local && user?._id === 'sample';
  return (
    <PageContainer
      eyebrow={local ? (sample ? 'BudgetBrain · Sample budget' : 'BudgetBrain · Saved on this device') : 'Overview'}
      title={local ? (sample ? 'Your payday plan' : user.name) : 'Your payday guardrail'}
      description={local ? sample ? 'Explore fictional figures here. Choose My budget to save your own.' : 'Your budget is saved in this browser. Download an encrypted backup in Settings.' : 'Check what is available after protecting essentials.'}
      actions={local && <div className="device-shortcuts">
        <Link to="/smart-add"><Plus size={16}/>Smart Add</Link>
        <Link to="/coach"><Sparkles size={16}/>Ask AI</Link>
      </div>}
    >
      {error && <p className="data-warning" role="status">{error}</p>}
      {local && <Runway/>}
      <MoneyModePanel />
      {!local && <Runway />}
      <MiniGuardPreview />
      <InsightCards />
      <InsightCharts />
      <div className="dashboard-grid">
        <div className="dashboard-grid__main">
          <DemoBankPanel />
          <SmartEntryPanel />
          <RecentTransactions />
        </div>
      </div>
    </PageContainer>
  );
}
