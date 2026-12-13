import { useFinance } from '../../hooks/useFinance';
import { cash } from '../planning/display';
import Card from '../common/Card';

export default function InsightCharts() {
  const { insights } = useFinance();
  if (!insights) return null;

  const categories = (insights.spendingByCategory || []).filter((item) => item.amount > 0).slice(0, 5);
  const maxCategory = Math.max(...categories.map((item) => item.amount), 1);
  const mode = insights.moneyMode;
  const total = mode ? mode.protectedMoney + mode.guiltFreeSpending : 0;

  return (
    <section className="chart-strip chart-strip--compact plan-charts" aria-label="Payday guardrail charts">
      <Card className="mini-chart-card">
        <h2>Spending by category</h2>
        <p>{categories.length ? 'Largest categories this month' : 'No expenses recorded this month.'}</p>
        {categories.map((item) => (
          <div className="bar-row" key={item.category}>
            <span>{item.category}</span>
            <div><i style={{ width: `${(item.amount / maxCategory) * 100}%` }} /></div>
            <strong>{cash(item.amount)}</strong>
          </div>
        ))}
      </Card>
      <Card className="mini-chart-card">
        <h2>Protected vs safe to spend</h2>
        {!mode || mode.status === 'setup' ? <p>Set your balance and payday to see the breakdown.</p> : (
          <>
            {total > 0 && (
              <div className="stacked-money">
                <span style={{ width: `${(mode.protectedMoney / total) * 100}%` }} />
                <i style={{ width: `${(mode.guiltFreeSpending / total) * 100}%` }} />
              </div>
            )}
            <p>Protected costs {cash(mode.protectedMoney)} · Available {cash(mode.guiltFreeSpending)}</p>
            {mode.recoveryGap > 0 && <p>Shortfall {cash(mode.recoveryGap)}</p>}
          </>
        )}
      </Card>
    </section>
  );
}
