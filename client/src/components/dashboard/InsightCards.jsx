import { Landmark, ListChecks, Shield, Waves } from 'lucide-react';
import { useFinance } from '../../hooks/useFinance';
import { cash } from '../planning/display';
import Card from '../common/Card';

export default function InsightCards() {
  const { insights } = useFinance();
  if (!insights) return null;
  const mode = insights.moneyMode;
  const linked = insights.linkedBalance != null;
  const cards = [
    linked ? { label: 'Bank balance', value: cash(insights.linkedBalance), detail: 'Last linked account balance', icon: Landmark }
      : { label: 'Demo Bank Status', value: insights.demoBank?.connected ? 'Connected' : 'Not connected', detail: insights.demoBank?.message, icon: Landmark },
    { label: 'Protected Essentials', value: mode?.status === 'setup' ? 'Pending' : cash(mode?.protectedMoney), detail: 'Due before payday', icon: Shield },
    { label: 'Money Pressure', value: insights.moneyPressure?.level || 'Not Ready', detail: insights.moneyPressure?.reason || 'Setup needed', icon: Waves },
    { label: 'Recent Transactions', value: String(insights.transactionCount ?? 0), detail: 'All entries this month', icon: ListChecks },
  ];

  return (
    <section className="insight-grid plan-insights" aria-label="Monthly transaction insights">
      {cards.map(({ label, value, detail, icon: Icon }) => (
        <Card className="insight-card" key={label}>
          <Icon size={18} />
          <span>{label}</span>
          <strong>{value}</strong>
          {detail && <small>{detail}</small>}
        </Card>
      ))}
      {insights.categoryWarning && <p className="insight-warning" role="status">{insights.categoryWarning}</p>}
    </section>
  );
}
