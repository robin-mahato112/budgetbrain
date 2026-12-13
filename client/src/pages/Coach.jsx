import { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, LockKeyhole, Send, Sparkles } from 'lucide-react';
import { projectRunway } from '../../../server/services/runway.js';
import AppLink from '../components/common/AppLink';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import PageContainer from '../components/layout/PageContainer';
import { dateLabel } from '../components/planning/display';
import { useFinance } from '../hooks/useFinance';
import { answerBudget, currencyOf, formatter } from '../local/answers';
import '../styles/forms.css';
import '../styles/coach.css';

const forecast = 'Will I make it to payday?';
const monthly = 'Show my monthly summary';
const spending = 'Where did I spend the most?';

function Ask({ insights, run }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState(run ? forecast : monthly);
  const [shiftId, setShiftId] = useState('');
  const answer = useMemo(() => answerBudget(question, insights, run, shiftId), [question, insights, run, shiftId]);
  const money = formatter(insights);
  const prompts = run ? [
    forecast, 'What if I miss a shift?', 'How much per day?', 'What bills are due?',
    run.covered ? 'Explain Safe to Spend' : 'How can I recover?', spending,
  ] : [monthly, spending];
  function ask(text) {
    setQuestion(text.trim());
    setShiftId('');
    setDraft('');
  }
  return (
    <Card className="coach-ask" aria-labelledby="coach-heading">
      <h2 id="coach-heading"><Sparkles size={20} aria-hidden="true"/>Ask about your budget</h2>
      <form onSubmit={event => { event.preventDefault(); if (draft.trim()) ask(draft); }}>
        <input className="input" aria-label="Ask a budget question" placeholder={run ? 'Can I afford ' + money(100) + '?' : spending}
          value={draft} maxLength={200} spellCheck={false} autoComplete="off" onChange={event => setDraft(event.target.value)} />
        <Button icon={Send} type="submit" disabled={!draft.trim()} aria-label="Ask question">Ask</Button>
      </form>
      <div className="coach-prompts">
        {prompts.map(prompt => <button type="button" key={prompt} aria-pressed={prompt === question}
          onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>
      <div className={'coach-response' + (answer.short ? ' coach-response--gap' : '')}>
        <div role="status" aria-atomic="true">
          <span>{question}</span>
          <h3>{answer.title}</h3>
          <p>{answer.text}</p>
        </div>
        {answer.shifts?.length > 1 && (
          <label className="field">
            <span className="field__label">Shift to leave out</span>
            <select className="input" value={shiftId} onChange={event => setShiftId(event.target.value)}>
              <option value="">Choose a shift</option>
              {answer.shifts.map(shift => <option key={shift.id} value={shift.id}>
                {shift.name} · {dateLabel(shift.date)} · {money(shift.amount)}
              </option>)}
            </select>
          </label>
        )}
      </div>
      <p className="coach-note"><LockKeyhole size={15} aria-hidden="true"/>Questions stay on this device. Previews leave your budget unchanged.</p>
    </Card>
  );
}

function Basis({ insights, run }) {
  const money = formatter(insights);
  return (
    <Card as="aside" className="coach-basis">
      <h2><CalendarDays size={19} aria-hidden="true"/>{run ? 'Before ' + dateLabel(run.nextPayday) : 'Plan for payday'}</h2>
      {run ? <>
        <dl>
          <div><dt>Balance today</dt><dd>{money(insights.moneyMode.currentBalance)}</dd></div>
          <div><dt>Confirmed pay</dt><dd>{money(run.confirmedIncome)}</dd></div>
          <div><dt>Essentials</dt><dd>{money(insights.moneyMode.protectedMoney)}</dd></div>
          <div><dt>Optional costs</dt><dd>{money(run.optionalTotal)}</dd></div>
          <div><dt>Estimated extras</dt><dd>{insights.pace?.daily == null ? 'Unknown' : money(run.totalExtras)}</dd></div>
        </dl>
        <p>{insights.pace?.daily == null ? 'No daily estimate yet. Forecasts include scheduled costs only.' :
          'Extras use ' + (run.byWeekday ? 'weekday estimates' : 'your recent daily average') + '.'} Bills come before same-day pay. The payday deposit is excluded.</p>
        <p>Safe to Spend only protects essentials. Coach previews also count optional costs and estimated extras.</p>
        <AppLink className="text-link" href="/planner">Review the schedule <ArrowRight size={14} aria-hidden="true"/></AppLink>
      </> : <>
        <p>Set your balance and next payday to preview purchases, missed shifts and daily limits.</p>
        <AppLink className="text-link" href="/payday-setup">Set balance and payday <ArrowRight size={14} aria-hidden="true"/></AppLink>
      </>}
    </Card>
  );
}

export default function Coach() {
  const { insights, error } = useFinance();
  const run = useMemo(() => insights && projectRunway(insights, { pace: insights.pace }), [insights]);
  if (!insights) return <p role="status">Loading your budget…</p>;
  return (
    <PageContainer eyebrow="On-device AI coach" title="Ask BudgetBrain"
      description={'Ask one short question in English. BudgetBrain uses your latest figures in ' + currencyOf(insights) + '.'}>
      {error && <p role="alert" className="data-warning">{error}</p>}
      {insights.demoBank?.connected && <p className="data-warning">Your answers use the fictional demo bank data.</p>}
      <div className="local-coach">
        <Ask key={currencyOf(insights) + (run?.today ?? 'setup')} insights={insights} run={run}/>
        <Basis insights={insights} run={run}/>
      </div>
    </PageContainer>
  );
}
