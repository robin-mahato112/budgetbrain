import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, BriefcaseBusiness, CalendarDays, Check, ChevronDown, CircleAlert,
  CircleCheck, CodeXml, RotateCcw, ShoppingBag, SlidersHorizontal, Smartphone, Undo2,
} from 'lucide-react';
import { cash, dateLabel, offsetDay } from '../src/components/planning/display.js';
import { localDate } from '../../server/services/calendar.js';
import { shiftEarnings } from '../../server/services/forecast.js';
import { DEFAULT_PLAN, demoEstimate, LIMITS, simulatePlan } from './payday.js';
import Coach from './Coach.jsx';
import mark from './icon.svg';
import './payday.css';

const weekday = day => dateLabel(day, { weekday: 'short', day: 'numeric', month: 'short' });
const dayName = day => dateLabel(day, { weekday: 'short' });
const offset = (result, index) => dateLabel(offsetDay(result.today, index));
const shiftValue = plan => shiftEarnings({ hours: plan.hours, hourlyRate: plan.rate });
const amount = value => value < 0 ? '−' + cash(-value) : cash(value);

function Field({ name, label, plan, apply }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState(false);
  const max = LIMITS[name];
  const edit = raw => {
    if (!/^\d*\.?\d{0,2}$/.test(raw) || Number(raw) > max) {
      setError(true);
      return;
    }
    setError(false);
    setDraft(raw);
    apply({ [name]: Number(raw) || 0 }, name);
  };
  return <label className="pd-field">
    <span>{label}</span>
    <span className="pd-input">$
      <input inputMode="decimal" autoComplete="off" aria-label={label}
        value={draft !== null && (Number(draft) || 0) === plan[name] ? draft : String(plan[name])} onFocus={e => e.target.select()}
        onBlur={() => { setDraft(null); setError(false); }}
        onChange={e => edit(e.target.value)} />
    </span>
    {error && <small role="alert">Use 0 to {max} with up to 2 decimals.</small>}
  </label>;
}

function ProjectionChart({ result }) {
  const { days, firstShortfall } = result;
  const max = Math.max(0, ...days.map(day => day.closing));
  const min = Math.min(0, ...days.map(day => day.low));
  const y = value => 8 + 96 * (max - value) / (max - min || 1);
  const zero = y(0);
  const x = i => 10 + 480 * i / (days.length - 1);
  const path = days.map((d, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(d.closing)).join(' ');
  const [cursor, setCursor] = useState(null);
  const index = Math.min(cursor ?? (firstShortfall ? days.findIndex(d => d.date === firstShortfall.date) : days.length - 1), days.length - 1);
  const current = days[index];
  const description = current.events.map(e => e.name + ' ' + (e.type === 'income' ? '+' : '−') + cash(e.amount));
  if (current.purchase) description.unshift('Purchase −' + cash(current.purchase));
  if (current.daily) description.push('Extras −' + cash(current.daily));
  return <div className="pd-chart">
    <div className="pd-row pd-chart-top">
      <span>End-of-day balance</span>
      <strong>{index ? dateLabel(current.date) : 'Today'} · {amount(current.closing)}</strong>
    </div>
    <div className="pd-plot">
      <svg viewBox="0 0 500 112" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="pd-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".28"/>
            <stop offset="100%" stopColor="currentColor" stopOpacity=".015"/>
          </linearGradient>
        </defs>
        <path d={path + ' L490 112 H10 Z'} fill="url(#pd-fill)" />
        <path d={'M10 ' + zero + ' H490'} stroke="#fff" opacity=".5" strokeDasharray="4 5" />
        <path d={path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span className="pd-zero" style={{ top: zero / 1.12 + '%' }}>$0</span>
      {days.map((d, i) =>
        <button key={d.date} type="button" className="pd-point" style={{ left: x(i) / 5 + '%', top: y(d.closing) / 1.12 + '%' }}
          aria-label={weekday(d.date) + ', close ' + amount(d.closing) + ', low ' + amount(d.low)}
          aria-pressed={i === index} onClick={() => setCursor(i)} onFocus={() => setCursor(i)}
          onPointerEnter={e => { if (e.pointerType === 'mouse') setCursor(i); }} />)}
    </div>
    <div className="pd-ticks">
      {days.map((d, i) => <span key={d.date} style={{ left: x(i) / 5 + '%' }}>
        {i === 0 ? 'Today' : days.length <= 7 ? dayName(d.date) : i === days.length - 1 || (i % 3 === 0 && i < days.length - 2) ? dateLabel(d.date) : ''}
      </span>)}
    </div>
    <p className="pd-detail">{description.join(' · ') || 'No planned activity'}{current.low < current.closing && ' · Low ' + amount(current.low)}</p>
  </div>;
}

function Outlook({ result, plan, simulate }) {
  const { covered, gap, ending, firstShortfall, lowest, daysUntilPayday, nextPayday } = result;
  const loss = !plan.cancelled && result.confirmedIncome > 0 && covered ? simulate({ cancelled: true }) : null;
  const atRisk = loss && !loss.covered;
  const zero = covered && lowest === 0;
  return <section className={'pd-outlook' + (covered ? '' : ' pd-risk')} aria-label="Payday forecast">
    <div className="pd-row">
      <span className="pd-status">{covered && !zero ? <CircleCheck size={16}/> : <CircleAlert size={16}/>}
        {covered ? zero ? 'No buffer' : 'On track' : 'Shortfall ahead'}</span>
      <span className="pd-date"><CalendarDays size={15}/>{daysUntilPayday} days to {dateLabel(nextPayday)}</span>
    </div>
    <div className="pd-verdict" role="status" aria-atomic="true">
      <h2>{cash(covered ? ending : gap)} {covered ? 'left' : 'short'}</h2>
      <p>{!covered ? <>First short by <b>{cash(firstShortfall.gap)}</b> on <b>{weekday(firstShortfall.date)}</b> · {firstShortfall.cause}. {gap > firstShortfall.gap && <>The gap grows to {cash(gap)}.</>}</>
        : zero ? 'Your balance touches $0 before payday. There’s no room for an unexpected cost.'
        : atRisk ? <>Lose this shift and you’re <b>{cash(loss.gap)} short</b> before payday.</>
        : <>At {cash(result.daily)} a day in extras, your lowest balance is <b>{cash(lowest)}</b>.</>}</p>
    </div>
    <ProjectionChart result={result} key={JSON.stringify(plan)} />
    <div className="pd-stats">
      <div><span>Daily limit for extras</span><strong>{cash(result.safeDaily)}</strong></div>
      <div><span>Purchase limit today</span><strong>{cash(result.maxPurchase)}</strong></div>
    </div>
    {result.recovery.withoutDailyGap > 0 && <p className="pd-footnote">Even at $0 a day, this plan falls {cash(result.recovery.withoutDailyGap)} short.</p>}
  </section>;
}

function Options({ result, plan, apply, simulate }) {
  const value = shiftValue(plan);
  const late = plan.shiftDay >= plan.payday;
  const before = simulate({ purchase: 0 });
  return <section className="pd-options" aria-label="Try a change">
    <article>
      <div className="pd-row">
        <h2><BriefcaseBusiness size={20}/>Café shift</h2>
        <strong className="pd-pay">{plan.cancelled ? <s>+{cash(value)}</s> : '+' + cash(value)}</strong>
      </div>
      <p>{plan.hours} hours × {cash(plan.rate)} take-home per hour · Paid {offset(result, plan.shiftDay)}</p>
      <div className="pd-actions">
        <button className="pd-primary" onClick={() => apply({ cancelled: !plan.cancelled })}>
          {plan.cancelled ? 'Restore shift' : 'Cancel shift'}</button>
        <label className="pd-hours">Hours
          <input aria-label="Shift hours" type="range" min="0" max="24" step={Number.isInteger(plan.hours * 4) ? ".25" : ".01"} value={plan.hours}
            disabled={plan.cancelled} onChange={e => apply({ hours: Number(e.target.value) }, 'hours')}/>
          <strong>{plan.hours}</strong>
        </label>
      </div>
      {(late || plan.cancelled) && <p className="pd-excluded">{plan.cancelled ? 'Cancelled. This pay is excluded.' : 'Paid on or after payday. This pay is excluded.'}</p>}
    </article>
    <article>
      <h2><ShoppingBag size={20}/>Can I buy this today?</h2>
      <div className="pd-buy">
        <Field name="purchase" label="Purchase price" plan={plan} apply={apply}/>
        {[0, 60, 120].map(price => <button key={price} aria-pressed={plan.purchase === price}
          onClick={() => apply({ purchase: price })}>{price ? cash(price) : 'Clear'}</button>)}
      </div>
      <p>{!plan.purchase ? before.covered ? <>Up to <b>{cash(result.maxPurchase)}</b> fits at {cash(plan.daily)} a day in extras.</>
        : <>Already <b>{cash(before.gap)} short</b> without a purchase.</>
        : <>Lowest balance · <b>{amount(before.lowest)}</b> before → <b>{amount(result.lowest)}</b> after</>}</p>
    </article>
    <div className="pd-bills" aria-label="Planned costs">
      <div>Rent <strong>{cash(plan.rent)}</strong></div>
      <div>Utilities <strong>{cash(plan.bill)}</strong></div>
      <div>Subscription <strong>{plan.paused ? 'Paused' : cash(plan.optional)}</strong></div>
    </div>
    <details className="pd-edit">
      <summary><SlidersHorizontal size={18}/>Edit budget &amp; pay dates<ChevronDown size={18}/></summary>
      <div className="pd-fields">
        {[
          ['balance', 'Balance today'], ['daily', 'Daily extras'], ['rent', 'Rent · ' + offset(result, 3)],
          ['bill', 'Utilities · ' + offset(result, 4)], ['optional', 'Subscription · ' + offset(result, 2)], ['rate', 'Take-home per hour'],
        ].map(([name, label]) => <Field key={name} {...{ name, label, plan, apply }} />)}
        <label className="pd-field"><span>Shift paid</span>
          <select aria-label="Shift pay date" value={plan.shiftDay} onChange={e => apply({ shiftDay: Number(e.target.value) })}>
            {Array.from({ length: 15 }, (_, i) => <option key={i} value={i}>{i ? offset(result, i) : 'Today'}</option>)}
          </select>
        </label>
        <label className="pd-field"><span>Next payday</span>
          <select aria-label="Next payday" value={plan.payday} onChange={e => apply({ payday: Number(e.target.value) })}>
            {Array.from({ length: 10 }, (_, i) => <option key={i} value={i+5}>{offset(result, i+5)}</option>)}
          </select>
        </label>
      </div>
      <label className="pd-toggle"><input type="checkbox" checked={plan.paused} onChange={e => apply({ paused: e.target.checked })}/>Pause subscription</label>
    </details>
  </section>;
}

function Recovery({ result, plan, apply, simulate }) {
  const { purchase, safeDaily, daily, recovery, optionalTotal } = result;
  const options = [];
  if (daily > safeDaily) options.push(['Try ' + cash(safeDaily) + '/day', { daily: safeDaily }]);
  if (purchase) options.push(['Skip purchase', { purchase: 0 }]);
  if (!plan.paused && optionalTotal) options.push(['Pause subscription', { paused: true }]);
  const essentials = simulate({ daily: 0, purchase: 0, paused: true });
  return <section className="pd-recovery" aria-label="Recovery plan">
    <h2>Close the {cash(result.gap)} gap</h2>
    <p>{recovery.essentialGap > 0 ? <>Even with essentials only, {recovery.essentialCause} leaves a <b>{cash(essentials.firstShortfall.gap)} gap by {dateLabel(recovery.essentialDate)}</b>.
      {' '}The gap reaches {cash(recovery.essentialGap)}. Check the due date or confirm extra income before counting on it.</>
      : 'Try one change at a time. Each option shows what happens to the whole plan.'}</p>
    {options.length > 0 && <div className="pd-fixes">
      {options.map(([label, patch]) => {
        const trial = simulate(patch);
        return <button key={label} type="button" onClick={() => apply(patch)}>
          <b>{label}</b>
          <span>{trial.covered ? <><Check size={15}/>Gap closed · {cash(trial.ending)} left</>
            : trial.gap === result.gap ? 'Gap unchanged' : cash(trial.gap) + ' still short'}</span>
        </button>;
      })}
    </div>}
  </section>;
}

function Ledger({ result, estimate, plan, apply }) {
  return <details className="pd-ledger">
    <summary><CalendarDays size={18}/>Day-by-day breakdown<ChevronDown size={18}/></summary>
    <p>Purchases happen now. Bills come before same-day deposits. Daily extras come last. The next payday deposit is excluded.</p>
    {result.days.map((d, i) => <article key={d.date}>
      <strong>{i === 0 ? 'Today' : weekday(d.date)}</strong>
      <div><span>Open {amount(d.opening)}</span>
        {d.purchase > 0 && <span>Purchase −{cash(d.purchase)}</span>}
        {d.events.map(e => <span key={e.id}>{e.name} {e.type === 'income' ? '+' : '−'}{cash(e.amount)}</span>)}
        <span>Extras −{cash(d.daily)}</span>
      </div>
      <div className="pd-close"><b>Close {amount(d.closing)}</b><span>Low {amount(d.low)}</span></div>
    </article>)}
    <p>The daily limit holds the purchase fixed. The purchase limit holds daily extras fixed. Both test the lowest balance before payday.</p>
    <p>Estimated extras average {cash(estimate.daily)}/day over {estimate.sampleDays} fictional days. The daily estimate missed by {cash(estimate.mae)} on average in the last week. You can change it under Edit budget.</p>
    {plan.daily !== estimate.daily && <button className="pd-primary" onClick={() => apply({ daily: estimate.daily })}>Use estimate of {cash(estimate.daily)}/day</button>}
  </details>;
}

// Keep the outcome visible when editing below the forecast on a small screen.
function PinnedResult({ result }) {
  const [visible, setVisible] = useState(false);
  const marker = useRef(null);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.boundingClientRect.top < 0 && !entry.isIntersecting));
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, []);
  return <>
    <div className="pd-marker" ref={marker}/>
    {visible && <button className={'pd-pinned' + (result.covered ? '' : ' pd-pinned-risk')}
      onClick={() => window.scrollTo({ top: 0 })}>
      <span>{result.covered ? cash(result.ending) + ' left' : cash(result.gap) + ' short'}</span>
      View forecast ↑
    </button>}
  </>;
}

export default function Payday({ hidden }) {
  const [now, setNow] = useState(() => new Date());
  const estimate = useMemo(() => demoEstimate(now), [now]);
  const defaults = { ...DEFAULT_PLAN, daily: estimate.daily ?? DEFAULT_PLAN.daily };
  const [history, setHistory] = useState([{ plan: defaults }]);
  const [version, setVersion] = useState(0);
  const plan = history.at(-1).plan;
  const simulate = patch => simulatePlan({ ...plan, ...patch }, now);
  const result = simulate({});
  useEffect(() => {
    const tick = () => {
      const date = new Date();
      if (localDate(date, 'Australia/Sydney') !== result.today) setNow(date);
    };
    const interval = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', tick); };
  }, [result.today]);
  const apply = (patch, group) => setHistory(prev => {
    const last = prev.at(-1);
    if (Object.keys(patch).every(key => last.plan[key] === patch[key])) return prev;
    const base = group && last.group === group ? prev.slice(0, -1) : prev.slice(-29);
    return [...base, { group, plan: { ...last.plan, ...patch } }];
  });
  const props = { plan, result, apply, simulate };
  function reset() {
    setHistory([{ plan: defaults }]);
    setVersion(v => v + 1);
  }
  if (hidden) return null;
  return <div className="pd-app">
    <header><nav>
      <div className="brand"><img src={mark} alt="" width="38" height="38"/>BudgetBrain</div>
      <a className="demo-tag" href="/">Full dashboard</a>
      <a href="#phone"><Smartphone size={16}/>Phone example</a>
      <button className="reset" onClick={reset}><RotateCcw size={15}/>Reset<span> demo</span></button>
    </nav></header>
    <main>
      <div className="pd-intro">
        <div><h1>Will I make it to payday?</h1>
          <p><span className="pd-fiction">Fictional demo · </span>Try losing a shift or buying something today. See which bills still fit.</p>
        </div>
        <span>Fictional budget · AUD</span>
      </div>
      <div className="pd-grid">
        <div className="pd-summary"><Outlook {...props}/><PinnedResult result={result}/></div>
        <Options {...props}/>
      </div>
      <div className="pd-assumptions">
        <span>Starting with <b>{cash(plan.balance)}</b> · <b>{cash(plan.daily)}/day</b> in extras{plan.paused ? ' · Subscription paused' : ''}</span>
        <button disabled={history.length < 2} onClick={() => setHistory(prev => prev.length > 1 ? prev.slice(0, -1) : prev)}><Undo2 size={15}/>Undo</button>
      </div>
      {!result.covered && <Recovery {...props}/>}
      <Coach key={version} {...props}/>
      <Ledger {...props} estimate={estimate}/>
      <footer><a href="/">Open the full dashboard</a><span>Fictional estimates only · No bank connection</span>
        <a href="https://github.com/robin-mahato112/budgetbrain" target="_blank" rel="noreferrer"><CodeXml size={17}/>View code<ArrowUpRight size={14}/></a></footer>
    </main>
  </div>;
}
