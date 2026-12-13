import { projectRunway } from '../../../../server/services/runway.js';
import { useState } from 'react';
import { CheckCircle2, HelpCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { useFinance } from '../../hooks/useFinance';
import { budgetService } from '../../services/budgetService';
import { chatService } from '../../services/chatService';
import { formatCurrency } from '../../utils/formatCurrency';
import { Alerts, Breakdown } from '../planning/PlanSummary';
import { cash, dateLabel, moneyProps, syncLabel } from '../planning/display';
import AppLink from '../common/AppLink';
import Button from '../common/Button';
import Card from '../common/Card';
import Input from '../common/Input';
import '../../styles/planning.css';

function PurchaseExplanation({ result }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');

  const local = import.meta.env.VITE_BROWSER_APP === 'true';
  if (!local && !result.insights.preferences?.allowAiFinancialSummary) {
    return <p className="plan-hint">AI explanations are off. <AppLink href="/settings#ai" className="text-link">Review AI settings</AppLink></p>;
  }

  async function explain() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const data = await chatService.explainPurchase(Number(result.form.amount), result.revision);
      setText(data.explanation);
    } catch (requestError) {
      const data = requestError.response?.data;
      const unavailable = ['AI_FEATURES_DISABLED', 'AI_NOT_CONFIGURED', 'AI_PROVIDER_ERROR', 'AI_EMPTY_RESPONSE'];
      setError(unavailable.includes(data?.error?.code)
        ? 'AI is unavailable right now. The purchase check above still works.'
        : data?.message || 'Could not explain this purchase. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="purchase-explanation">
      {text ? (
        <><strong>{local ? 'Calculated on this device' : 'AI explanation'}</strong><p>{text}</p><small>Check the figures above before deciding.</small></>
      ) : (
        <Button type="button" size="small" variant="secondary" icon={Sparkles} onClick={explain} disabled={pending}>
          {pending ? 'Explaining purchase…' : 'Explain this purchase'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Simulator({ insights }) {
  const local = import.meta.env.VITE_BROWSER_APP === 'true';
  const [form, setForm] = useState({ amount: '', category: '', description: '' });
  const [outcome, setOutcome] = useState(null);
  const [pending, setPending] = useState(false);
  // Changing input or refreshing the underlying plan invalidates the previous simulation.
  const result = outcome?.insights === insights && outcome?.form === form ? outcome : null;
  const change = (field) => (event) => setForm({ ...form, [field]: event.target.value });

  const projected = result?.ok && local && projectRunway(insights, { pace: insights.pace, purchase: Number(form.amount) });
  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setOutcome(null);
    try {
      const simulation = await budgetService.checkAffordability(form);
      setOutcome({ form, insights, ...simulation });
    } catch (requestError) {
      setOutcome({ form, insights, error: requestError.response?.data?.message || 'Could not check this purchase right now.' });
    } finally {
      setPending(false);
    }
  };

  return (
    <Card className="afford-card">
      <div className="money-mode-card__header">
        <HelpCircle size={22} />
        <div><span>{local ? 'Purchase check' : 'Can I afford this?'}</span><strong>Test a purchase</strong></div>
      </div>
      <p className="plan-hint">See how a purchase today changes future balances. This check leaves your ledger unchanged.</p>
      <form onSubmit={submit} className="afford-form">
        <Input label="Purchase amount" {...moneyProps} value={form.amount} onChange={change('amount')} placeholder="180" />
        <Input label="Category" value={form.category} onChange={change('category')} maxLength={80} placeholder="Dining, shopping, transport" />
        <Input label="Description" value={form.description} onChange={change('description')} maxLength={500} placeholder="What are you considering?" />
        <Button type="submit" icon={CheckCircle2} disabled={pending}>{pending ? 'Checking…' : 'Check purchase'}</Button>
      </form>
      {result?.error && <p className="form-error" role="alert">{result.error}</p>}
      {result?.message && (
        <div className={`afford-result ${result.affordable === false || projected?.covered === false ? 'plan-caution' : ''}`} role="status">
          {projected && <div className="purchase-context">
            <strong>{projected.covered ? cash(projected.ending) + ' left before payday' : cash(projected.gap) + ' short before payday'}</strong>
            <p>Includes all scheduled costs and {cash(projected.totalExtras)} in estimated extras.</p>
            <p>Essentials-only check</p>
          </div>}
          {result.recoveryGap > 0 ? (
            <>
              <strong className="purchase-gap">{formatCurrency(result.recoveryGap, { decimals: 2 })} short before payday</strong>
              <p>{result.shortfallBefore > 0
                ? `This purchase would add ${cash(form.amount)} to your existing shortfall.`
                : `You have ${cash(result.safeToSpendBefore)} available for this ${cash(form.amount)} purchase.`}</p>
            </>
          ) : <p>{result.message}</p>}
          {result.ok && <PurchaseExplanation key={result.revision} result={result} />}
          {result.horizons?.length > 0 && (
            <>
              <h3>Projected balances after purchase</h3>
              <div className="plan-simulation">
                {result.horizons.map((entry) => (
                  <div key={entry.days}>
                    <span>{entry.days} days</span>
                    <strong className={entry.balance < 0 ? 'plan-negative' : ''}>{cash(entry.balance)}</strong>
                    <span>Before {cash(insights.forecast?.horizons?.find((row) => row.days === entry.days)?.balance)}</span>
                  </div>
                ))}
              </div>
              <p className="plan-hint">Includes all scheduled costs and confirmed pay.</p>
            </>
          )}
        </div>
      )}
      <AppLink href="/planner" className="text-link">See the full balance forecast →</AppLink>
    </Card>
  );
}

function SetupSteps() {
  return (
    <Card className="afford-card">
      <h2>Start your plan</h2>
      <p className="plan-hint">Add income, rent, bills and any other costs you expect. You can then test purchases against your plan.</p>
      <AppLink className="button button--primary button--medium" href="/payday-setup">Set balance and payday</AppLink>
      <AppLink className="button button--secondary button--medium" href="/protected-essentials">Add upcoming bills</AppLink>
      <AppLink className="text-link" href="/connect-bank">{import.meta.env.VITE_BROWSER_APP === 'true' ? 'Explore the demo bank' : 'Explore bank connections'} →</AppLink>
    </Card>
  );
}

export default function MoneyModePanel() {
  const { insights } = useFinance();
  const [response, setResponse] = useState(null);
  const [explaining, setExplaining] = useState(false);
  const mode = insights?.moneyMode;
  if (!mode) return null;

  const pressure = insights.moneyPressure;
  const isRecovery = mode.status === 'recovery';
  const isSetup = mode.status === 'setup';
  const local = import.meta.env.VITE_BROWSER_APP === 'true';
  const mayExplain = !isSetup && (local || insights.preferences?.allowAiFinancialSummary === true);
  const amount = cash(isRecovery ? mode.recoveryGap : mode.guiltFreeSpending);
  const action = pressure?.action || (isSetup || isRecovery ? mode.message : `You can spend up to ${amount} before payday.`);
  const explanation = mayExplain && response?.insights === insights ? response : null;

  const explainNumber = async () => {
    if (explaining || !mayExplain) return;
    setExplaining(true);
    setResponse(null);
    try {
      const result = await chatService.explainSafeToSpend();
      setResponse({ insights, text: result.explanation });
    } catch (error) {
      const code = error.response?.data?.error?.code;
      setResponse({ insights, error: code === 'AI_NOT_CONFIGURED' || code === 'AI_FEATURES_DISABLED'
        ? 'AI explanations are unavailable. See the calculation breakdown below.'
        : error.response?.data?.message || 'Could not explain this number right now.' });
    } finally {
      setExplaining(false);
    }
  };

  return (
    <>
      <Alerts alerts={insights.alerts} />
      <section className={`money-mode-panel money-mode-panel--${mode.status}`} aria-label="Your money mode">
        <Card className="money-mode-card">
          <div className="money-mode-card__header">
            <ShieldCheck size={22} />
            <div><span>{local ? 'Essentials only' : 'Your money mode'}</span><strong>{mode.name}</strong></div>
          </div>
          <div className="money-mode-hero-row">
            <strong className={`money-mode-hero ${amount.length > 10 ? 'money-mode-hero--long' : ''}`}>{isSetup ? 'Setup needed' : amount}</strong>
            {mayExplain && (
              <Button type="button" size="small" variant="secondary" icon={Sparkles} onClick={explainNumber} disabled={explaining}>
                {explaining ? 'Explaining…' : 'Explain this'}
              </Button>
            )}
          </div>
          <span className="money-mode-hero-label">{isRecovery ? 'Recovery gap' : isSetup ? (mode.holdReason || 'Protected money not set') : local ? 'After essentials · before optional costs and extras' : 'Safe to Spend'}</span>
          <div className="mode-metrics">
            <Metric label="Current balance" value={mode.hasBalance === false ? 'Not set' : cash(mode.currentBalance)} />
            <Metric label="Protected money" value={isSetup ? 'Pending' : cash(mode.protectedMoney)} />
            <Metric label="Next payday" value={dateLabel(mode.nextPayday)} />
            <Metric label="Money pressure" value={pressure?.level || 'Not Ready'} />
            <Metric label="Confidence" value={insights.confidence?.level || 'Not Ready'} />
            <Metric label="Last balance update" value={syncLabel(insights.confidence?.lastUpdatedAt, insights.preferences?.timezone)} />
          </div>
          {!insights.alerts?.some((alert) => alert.message === action) && <p className="mode-guidance">{action}</p>}
          {!isSetup && mode.protectedMoney === 0 && (
            <p>There are no protected costs due before payday. <AppLink className="text-link" href="/protected-essentials">Check upcoming bills →</AppLink></p>
          )}
          {explanation?.error && <p className="form-error" role="alert">{explanation.error}</p>}
          {explanation?.text && <p className="mode-guidance" role="status">{local && <strong>Calculated on this device · </strong>}{explanation.text}</p>}
          <Breakdown mode={mode} />
          {isRecovery && (
            <div className="priority-columns">
              <div>
                <h3>Recovery plan</h3>
                <ul>{mode.survivalPriorities.map((item, index) => <li key={index}>{item}</li>)}</ul>
              </div>
              <div>
                <h3>Pause or reduce</h3>
                <ul>{mode.pauseOrReduce.map((item, index) => <li key={index}>{item}</li>)}</ul>
              </div>
            </div>
          )}
        </Card>
        {isSetup ? <SetupSteps /> : <Simulator insights={insights} />}
      </section>
    </>
  );
}

function Metric({ label, value }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}
