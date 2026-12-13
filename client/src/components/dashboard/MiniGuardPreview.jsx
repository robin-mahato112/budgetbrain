import { ShieldCheck } from 'lucide-react';
import { useFinance } from '../../hooks/useFinance';
import { cash, dateLabel, syncLabel } from '../planning/display';
import Card from '../common/Card';
import '../../styles/planning.css';

export default function MiniGuardPreview() {
  const { insights } = useFinance();
  const mode = insights?.moneyMode;
  if (!mode) return null;
  const isRecovery = mode.status === 'recovery';
  const isSetup = mode.status === 'setup';
  const amount = isRecovery ? mode.recoveryGap : mode.guiltFreeSpending;
  return (
    <Card className={`mini-guard mini-guard--${mode.status}`}>
      <div className="mini-guard__small">
        <ShieldCheck size={18} />
        <div>
          <strong>{isSetup ? 'Set up your plan' : `${cash(amount)} ${isRecovery ? 'Gap' : 'Safe'}`}</strong>
          {!isSetup && <span>Until {dateLabel(mode.nextPayday)}</span>}
        </div>
      </div>
      <div className="mini-guard__expanded">
        <Metric label="Days until payday" value={isSetup ? '—' : mode.daysUntilPayday ?? '—'} />
        <Metric label="Daily Safe Amount" value={isSetup ? '—' : cash(mode.dailySafe)} />
        <Metric label="Protected Money" value={isSetup ? '—' : cash(mode.protectedMoney)} />
        <Metric label="Money Pressure" value={insights.moneyPressure?.level || 'Not Ready'} />
        <Metric label="Confidence" value={insights.confidence?.level || 'Low'} />
        <Metric label="Last Synced" value={syncLabel(insights.demoBank?.lastSyncedAt || insights.confidence?.lastUpdatedAt, insights.preferences?.timezone)} />
      </div>
      <p>{insights.moneyPressure?.reason || mode.message}</p>
    </Card>
  );
}

function Metric({ label, value }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}
