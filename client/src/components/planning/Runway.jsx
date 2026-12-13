import AppLink from '../common/AppLink';
import { useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { projectRunway } from '../../../../server/services/runway.js';
import { useFinance } from '../../hooks/useFinance';
import Button from '../common/Button';
import Card from '../common/Card';
import Input from '../common/Input';
import { cash, dateLabel, moneyProps } from './display';
import '../../styles/planning.css';
import '../../styles/runway.css';

const initial = { daily: null, purchase: '', skipShiftId: '', pauseOptional: false };

function amountError(value) {
  if (value === '') return '';
  if (!/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(value)) return 'Use a positive amount or zero, with up to two decimals.';
  return Number(value) > Number(moneyProps.max) ? 'Maximum ' + cash(moneyProps.max) : '';
}

// Show the daily low, since closing balances can hide bills due before same-day pay.
function DailyLows({ plan }) {
  const { days, firstShortfall, lowest, lowestDate } = plan;
  const [cursor, setCursor] = useState(null);
  const index = cursor ?? days.findIndex((day) => day.date === (firstShortfall?.date ?? lowestDate));
  const day = days[index];
  const high = Math.max(0, ...days.map((entry) => entry.low));
  const low = Math.min(0, lowest);
  const y = (amount) => high === low ? 50 : 5 + 90 * (high - amount) / (high - low);
  const zero = y(0);
  const movements = [
    day.purchase > 0 && 'Purchase −' + cash(day.purchase),
    ...day.events.map((event) => event.name + ' ' + (event.type === 'income' ? '+' : '−') + cash(event.amount)),
    day.daily > 0 && 'Extras −' + cash(day.daily),
  ].filter(Boolean);

  function inspect(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const position = Math.floor(days.length * (event.clientX - left) / width);
    if (position >= 0 && position < days.length) setCursor(position);
  }

  return (
    <div className="runway-chart">
      <div className="plan-row">
        <strong>Daily low balance</strong>
        <span>{dateLabel(day.date)} · {cash(day.low)} low · {cash(day.closing)} close</span>
      </div>
      <div className="runway-bars" aria-hidden="true" onClick={days.length > 1 ? inspect : undefined}>
        <span className="runway-zero" style={{ top: zero + '%' }}>{cash(0)}</span>
        {days.map((entry, i) => (
          <div key={entry.date} className={i === index ? 'runway-selected' : ''}>
            <i className={entry.low < 0 ? 'runway-negative' : ''} style={{
              top: Math.min(zero, y(entry.low)) + '%',
              height: Math.abs(y(entry.low) - zero) + '%',
            }} />
          </div>
        ))}
      </div>
      {days.length > 1 && (
        <>
          <input type="range" aria-label="Inspect daily low" min={0} max={days.length - 1} value={index}
            aria-valuetext={dateLabel(day.date) + ', low ' + cash(day.low) + ', close ' + cash(day.closing)}
            onChange={(event) => setCursor(Number(event.target.value))} />
          <div className="plan-row"><span>Today</span><span>{dateLabel(days.at(-1).date)}</span></div>
        </>
      )}
      <p>{movements.join(' · ') || 'No money moves on this day.'}</p>
    </div>
  );
}

function Projection({ plan, changed, scheduledOnly }) {
  const { covered, gap, firstShortfall, ending, lowest, safeDaily, maxPurchase, recovery } = plan;
  const verdict = scheduledOnly ? 'Scheduled costs fit' : 'Yes, with ' + cash(ending) + ' left';
  return (
    <div className="runway-projection">
      <div role="status" className={'runway-result' + (covered ? '' : ' runway-result--gap')}>
        <span>{changed ? 'What if' : 'Forecast'} · {plan.daysUntilPayday} {plan.daysUntilPayday === 1 ? 'day' : 'days'} to {dateLabel(plan.nextPayday)}</span>
        <strong>{covered ? verdict : cash(gap) + ' short at the lowest point'}</strong>
        {firstShortfall
          ? <p>First short by {cash(firstShortfall.gap)} on {dateLabel(firstShortfall.date)} · {firstShortfall.cause}</p>
          : <p>Lowest balance {cash(lowest)} {plan.byWeekday ? 'with ' + cash(plan.totalExtras) + ' total in extras.' : 'at ' + cash(plan.daily) + ' a day in extras.'}</p>}
      </div>
      <DailyLows plan={plan} key={changed ? 'scenario' : 'forecast'} />
      <p>Today’s purchase comes first. Each day, bills come before confirmed deposits and daily extras come last. Income before payday totals {cash(plan.confirmedIncome)}.</p>
      {covered && <p>Daily limit with this purchase <strong>{cash(safeDaily)}</strong> · Purchase limit at this pace <strong>{cash(maxPurchase)}</strong></p>}
      {recovery.essentialGap > 0 && (
        <p className="runway-essential">Even with essentials only, the gap reaches <strong>{cash(recovery.essentialGap)}</strong>. Review {recovery.essentialCause} by {dateLabel(recovery.essentialDate)}.</p>
      )}
    </div>
  );
}

function Recovery({ plan, paused, update }) {
  const { recovery, purchase, safeDaily, daily, optionalTotal, gap } = plan;
  const steps = [];
  if (purchase > 0) steps.push(['Skip the ' + cash(purchase) + ' purchase', recovery.withoutPurchaseGap, { purchase: '' }]);
  if ((plan.byWeekday && plan.totalExtras > 0) || daily > safeDaily) {
    const label = (plan.byWeekday ? 'Set a flat limit of ' : 'Reduce extras to ') + cash(safeDaily) + '/day';
    steps.push([label, safeDaily > 0 ? 0 : recovery.withoutDailyGap, { daily: String(safeDaily) }]);
  }
  if (optionalTotal > 0 && !paused) steps.push(['Pause ' + cash(optionalTotal) + ' of optional costs', recovery.withoutOptionalGap, { pauseOptional: true }]);
  if (!steps.length) return null;

  return (
    <div className="runway-recovery">
      <h3>Try a change</h3>
      {steps.map(([label, remaining, change]) => (
        <button type="button" key={label} onClick={() => update(change)}>
          <span>{label}</span>
          <strong>{remaining === 0 ? 'Closes the gap' : remaining === gap ? 'Gap unchanged' : cash(remaining) + ' still short'}</strong>
        </button>
      ))}
    </div>
  );
}

function Scenario({ insights, baseline }) {
  const [test, setTest] = useState(initial);
  const update = (values) => setTest((current) => ({ ...current, ...values }));
  const daily = test.daily ?? String(baseline.daily);
  const dailyError = amountError(daily);
  const purchaseError = amountError(test.purchase);
  const skipShiftId = baseline.shifts.find((shift) => shift.id === test.skipShiftId)?.id ?? null;
  const changed = (baseline.byWeekday && test.daily !== null) || Number(daily) !== baseline.daily || Number(test.purchase) > 0 || !!skipShiftId || test.pauseOptional;
  const plan = dailyError || purchaseError ? null : changed
    ? projectRunway(insights, { pace: insights.pace, daily: test.daily === null ? null : Number(daily), purchase: Number(test.purchase), skipShiftId, pauseOptional: test.pauseOptional })
    : baseline;

  return (
    <Card className="plan-card runway" aria-labelledby="runway-title">
      <div className="plan-row">
        <h2 id="runway-title">Will I make it to payday?</h2>
        <Button type="button" variant="ghost" size="small" icon={RotateCcw} onClick={() => setTest(initial)}>Reset scenario</Button>
      </div>
      <p>Safe to Spend protects essentials. This forecast also includes optional costs unless paused, plus any daily extras.</p>
      <div className="runway-layout">
        {plan
          ? <Projection plan={plan} changed={changed} scheduledOnly={insights.pace?.daily == null && !plan.daily && !plan.purchase} />
          : <p role="alert">Check the highlighted amounts to see your forecast.</p>}
        <div className="runway-controls">
          <h3>Stress test your plan</h3>
          <p>Changes stay in this preview. Amounts in {insights.moneyMode.currency || insights.preferences?.currency || 'AUD'}.</p>
          <div className="form-grid">
            <Input label="Daily extras" type="text" inputMode="decimal" placeholder="0" value={daily} error={dailyError}
              aria-invalid={!!dailyError} onChange={(event) => update({ daily: event.target.value })} />
            <Input label="One-off spend today" type="text" inputMode="decimal" placeholder="0" value={test.purchase} error={purchaseError}
              aria-invalid={!!purchaseError} onChange={(event) => update({ purchase: event.target.value })} />
          </div>
          {insights.pace?.daily != null ? (
            <p>
              {baseline.byWeekday ? 'Weekday estimates' : 'Daily average'} from {insights.pace.sampleDays} days of flexible spending history · {cash(baseline.daily)}/day.
              {baseline.byWeekday && (test.daily === null ? ' Editing this average sets a flat daily limit.' : ' Using your fixed amount instead.')}
              {insights.pace.mae != null && ' Average error last week ' + cash(insights.pace.mae) + '/day.'}
              {insights.pace.confidence === 'low' && ' Low confidence. Check the amount.'}
            </p>
          ) : <p>No pace estimate yet. Add daily extras beyond your scheduled costs.</p>}
          {import.meta.env.VITE_BROWSER_APP === 'true' && baseline.shifts.length === 1 ? (
            <button className="scenario-shift" type="button" aria-pressed={!!skipShiftId}
              onClick={() => update({ skipShiftId: skipShiftId ? '' : baseline.shifts[0].id })}>
              <span>{skipShiftId ? 'Restore shift in preview' : 'What if I lose this shift?'}</span>
              <strong>{baseline.shifts[0].name} · {skipShiftId ? '+' : '−'}{cash(baseline.shifts[0].amount)}</strong>
            </button>
          ) : baseline.shifts.length > 0 && (
            <label className="field">
              <span className="field__label">What if a shift falls through?</span>
              <select className="input" value={skipShiftId ?? ''} onChange={(event) => update({ skipShiftId: event.target.value })}>
                <option value="">Keep all confirmed shifts</option>
                {baseline.shifts.map((shift) => (
                  <option key={shift.id} value={shift.id}>{shift.name} · {dateLabel(shift.date)} · −{cash(shift.amount)}</option>
                ))}
              </select>
            </label>
          )}
          {baseline.optionalTotal > 0 && (plan?.covered || test.pauseOptional) && (
            <label className="checkbox-field">
              <input type="checkbox" checked={test.pauseOptional} onChange={(event) => update({ pauseOptional: event.target.checked })} />
              Pause {cash(baseline.optionalTotal)} of optional costs
            </label>
          )}
          {plan && !plan.covered && <Recovery plan={plan} paused={test.pauseOptional} update={update} />}
          <AppLink className="text-link" href="/planner">{insights.demoBank?.connected ? 'View Planner' : 'Edit shifts in Planner'} <ArrowRight aria-hidden="true" size={14} /></AppLink>
        </div>
      </div>
    </Card>
  );
}

export default function Runway() {
  const { insights } = useFinance();
  const baseline = useMemo(() => insights?.forecast && projectRunway(insights, { pace: insights.pace }), [insights]);
  if (!baseline) return null;
  return <Scenario key={baseline.today + baseline.nextPayday} insights={insights} baseline={baseline} />;
}
