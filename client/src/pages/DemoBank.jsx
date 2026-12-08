import { FileSpreadsheet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import DemoBankPanel from '../components/dashboard/DemoBankPanel';
import BalanceComparison from '../components/dashboard/BalanceComparison';
import PageContainer from '../components/layout/PageContainer';

export default function DemoBank() {
  const navigate = useNavigate();
  return <PageContainer eyebrow="Manual data" title="Financial Sources" description="Manual snapshot, demo data only for sample scenarios. No live bank connection.">
    <div className="source-grid">
      <DemoBankPanel />
      <BalanceComparison />
      <Card className="source-card">
        <FileSpreadsheet size={24} /><span className="source-card__status">File import</span><h2>Transaction CSV</h2>
        <p>Preview and confirm exported history. Imports do not update your manually entered balance. Review detected recurring bills, then protect the ones that still need paying.</p>
        <div className="source-card__actions"><Button onClick={() => navigate('/transactions')}>Import CSV</Button></div>
      </Card>
    </div>
  </PageContainer>;
}
