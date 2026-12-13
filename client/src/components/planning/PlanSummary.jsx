import AppLink from '../common/AppLink';
import { BellRing, Landmark } from 'lucide-react';
import { cash, dateLabel } from './display';

export function DemoNotice() {
  return (
    <div className="plan-demo">
      <Landmark size={20} />
      <p>You’re exploring sample bank data. <AppLink className="text-link" href="/connect-bank">Disconnect the demo bank</AppLink> to update your own plan.</p>
    </div>
  );
}

export function Alerts({ alerts = [] }) {
  if (!alerts.length) return null;
  return (
    <section className="plan-alerts" aria-label="Money reminders">
      <BellRing size={18} />
      <ul>{alerts.map((alert) => <li key={alert.id}>{alert.message}</li>)}</ul>
    </section>
  );
}

export function Breakdown({ mode, open = false }) {
  if (!mode || mode.status === 'setup') return null;
  return (
    <details className="plan-explanation" open={open}>
      <summary>How this amount is calculated</summary>
      <dl className="plan-equation">
        <div><dt>Current balance</dt><dd>{cash(mode.currentBalance)}</dd></div>
        <div><dt>Confirmed income before payday</dt><dd>+{cash(mode.confirmedIncome ?? 0)}</dd></div>
        <div><dt>Protected costs before payday</dt><dd>−{cash(mode.protectedMoney)}</dd></div>
        {mode.timingBuffer > 0 && <div><dt>Set aside until deposits arrive</dt><dd>−{cash(mode.timingBuffer)}</dd></div>}
        <div><dt>{mode.status === 'recovery' ? 'Shortfall' : 'Available to spend'}</dt>
          <dd>{cash(mode.status === 'recovery' ? -mode.recoveryGap : mode.guiltFreeSpending)}</dd>
        </div>
      </dl>
      {mode.timingBuffer > 0 && <p>Later income cannot cover earlier bills or be spent before it arrives.</p>}
      {mode.breakdown?.length > 0 && (
        <ul>
          {mode.breakdown.map((event, index) => (
            <li key={`${event.id}-${event.date}-${index}`}>
              <span>{dateLabel(event.date)} · {event.name}</span>
              <strong>{event.type === 'income' ? '+' : '−'}{cash(event.amount)}</strong>
            </li>
          ))}
        </ul>
      )}
      <p>Unconfirmed pay and optional costs are excluded. Check the forecast for scheduled activity on and after payday.</p>
    </details>
  );
}
