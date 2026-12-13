import { useId, useState } from 'react';
import Card from '../common/Card';
import { cash, dateLabel } from './display';

function BalancePlot({ days, selected, showEstimates }) {
  const fill = useId().replace(/:/g, '');
  const balances = days.flatMap((day) => [day.balance, day.estimatedBalance]);
  const low = Math.min(...balances);
  const high = Math.max(...balances);
  const spread = high - low || 1;
  const x = (i) => ((i * 640) / Math.max(1, days.length - 1)).toFixed(2);
  const y = (value) => high === low ? 72 : 132 - ((value - low) / spread) * 120;
  // A step plot shows that cash moves on the transaction date, never between two days.
  const path = (field) => days.map((day, i) => i ? `H${x(i)}V${y(day[field])}` : `M0,${y(day[field])}`).join(' ');
  const marker = x(days.indexOf(selected));
  return (
    <div className="plan-chart">
      <div className="plan-chart-key">
        <span>Lowest <strong>{cash(low)}</strong></span>
        <span>Highest <strong>{cash(high)}</strong></span>
      </div>
      <svg viewBox="0 0 640 144" preserveAspectRatio="none" aria-label={`Daily balances from ${dateLabel(days[0].date)} to ${dateLabel(days.at(-1).date)}`} role="img">
        <defs>
          <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".21" />
            <stop offset="100%" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient>
        </defs>
        <path d={`${path('balance')} V144 H0Z`} fill={`url(#${fill})`} />
        {low < 0 && high >= 0 && <path d={`M0,${y(0)}H640`} stroke="var(--danger)" strokeDasharray="3 5" />}
        {showEstimates && <path d={path('estimatedBalance')} stroke="var(--warning)" strokeDasharray="5 4" strokeWidth="2" fill="none" />}
        <path d={path('balance')} stroke="currentColor" strokeWidth="2.5" fill="none" />
        <line x1={marker} x2={marker} y1="0" y2="144" stroke="var(--muted)" />
        <circle cx={marker} cy={y(selected.balance)} r="4" fill="currentColor" stroke="var(--surface)" strokeWidth="2" />
      </svg>
      <div className="plan-chart-key">
        <span>{dateLabel(days[0].date)}</span>
        <span className="plan-legend">Confirmed pay</span>
        {showEstimates && <span className="plan-legend plan-legend--projected">With estimates</span>}
        <span>{dateLabel(days.at(-1).date)}</span>
      </div>
    </div>
  );
}

function DayDetail({ day, today, hasBalance }) {
  return (
    <section className="plan-day-detail" aria-live="polite">
      <div className="plan-row">
        <h3>{dateLabel(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        {hasBalance && <strong className={day.balance < 0 ? 'plan-negative' : ''}>{cash(day.balance)} at close</strong>}
      </div>
      {day.events.length === 0 && <p>No payments scheduled.</p>}
      {day.events.map((event, i) => {
        const income = event.type === 'income';
        return (
          <div className="plan-row plan-event" key={`${event.id}-${event.date}-${i}`}>
            <div>
              <strong>{event.name}</strong>
              <p>{event.date < today && <span className="plan-negative">Overdue since {dateLabel(event.date)} · </span>}
                {income ? (event.confirmed ? 'Confirmed income' : 'Estimated income') : event.essential ? 'Protected cost' : 'Optional cost'}
              </p>
            </div>
            <strong className={income ? 'amount-positive' : ''}>{income ? '+' : '−'}{cash(event.amount)}</strong>
          </div>
        );
      })}
      {hasBalance && day.estimatedBalance !== day.balance && <p>Including unconfirmed income, the closing balance would be {cash(day.estimatedBalance)}.</p>}
    </section>
  );
}

function Calendar({ days, selected, onSelect, weekStart, hasBalance }) {
  const first = weekStart === 'Sunday' ? 0 : 1;
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const offset = (new Date(days[0].date + 'T00:00:00Z').getUTCDay() + 7 - first) % 7;
  return (
    <Card className="plan-card">
      <h2>Financial calendar</h2>
      <p>Select a day for its payments. Today includes any overdue costs.</p>
      <div className="plan-calendar" role="group" aria-label="Forecast dates">
        {weekdays.map((_, i) => <span key={i}>{weekdays[(i + first) % 7]}</span>)}
        {days.map((day, i) => {
          const hasPay = day.events.some((event) => event.type === 'income');
          const hasBill = day.events.some((event) => event.type === 'expense');
          return (
            <button key={day.date} type="button" style={i ? undefined : { gridColumnStart: offset + 1 }}
              aria-pressed={selected.date === day.date}
              aria-label={`${dateLabel(day.date)}, ${day.events.length} payment${day.events.length === 1 ? '' : 's'}${hasBalance ? ', closing balance ' + cash(day.balance) : ''}`}
              onClick={() => onSelect(i)}>
              {day.date.endsWith('-01') || !i ? dateLabel(day.date) : Number(day.date.slice(-2))}
              <span className="plan-markers">
                {hasPay && <i className="plan-pay" />}
                {hasBill && <i className="plan-bill" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="plan-chart-key">
        <span><i className="plan-pay" /> Income</span>
        <span><i className="plan-bill" /> Costs</span>
        <span>{dateLabel(days[0].date)} – {dateLabel(days.at(-1).date)}</span>
      </div>
      <DayDetail day={selected} today={days[0].date} hasBalance={hasBalance} />
    </Card>
  );
}

export default function Forecast({ forecast, hasBalance, weekStart }) {
  const [horizon, setHorizon] = useState(30);
  const [selectedIndex, setSelectedIndex] = useState(0);
  if (!forecast?.days?.length) return null;
  const days = forecast.days.slice(0, horizon + 1);
  const selected = days[Math.min(selectedIndex, days.length - 1)];
  const showEstimates = days.some((day) => day.estimatedBalance !== day.balance);

  return (
    <div className="plan-columns">
      <Card className="plan-card">
        <h2>Balance forecast</h2>
        <p>Closing balances include scheduled costs and confirmed income. The estimate also includes unconfirmed pay.</p>
        <div className="plan-horizons" role="group" aria-label="Forecast period">
          {forecast.horizons.map((item) => (
            <button type="button" key={item.days} aria-pressed={item.days === horizon}
              onClick={() => { setHorizon(item.days); setSelectedIndex(item.days); }}>
              <span>{item.days} days</span>
              <strong className={item.balance < 0 ? 'plan-negative' : ''}>{hasBalance ? cash(item.balance) : '—'}</strong>
              <small>{dateLabel(item.date)}</small>
            </button>
          ))}
        </div>
        {hasBalance ? (
          <>
            <BalancePlot days={days} selected={selected} showEstimates={showEstimates} />
            <label className="plan-row plan-scrub">
              <span>{dateLabel(selected.date)} · {cash(selected.balance)}</span>
              <input type="range" aria-label="Select forecast day" aria-valuetext={dateLabel(selected.date)}
                min={0} max={days.length - 1} value={days.indexOf(selected)} onChange={(e) => setSelectedIndex(Number(e.target.value))} />
            </label>
            <p>Balances are projections. Everyday spending outside your schedule will change the result.</p>
          </>
        ) : <p className="mode-guidance">Enter your current balance in Payday Setup to see the forecast.</p>}
      </Card>
      <Calendar days={days} selected={selected} onSelect={setSelectedIndex} weekStart={weekStart} hasBalance={hasBalance} />
    </div>
  );
}
