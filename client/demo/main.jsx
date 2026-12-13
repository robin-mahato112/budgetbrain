import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight, CalendarDays, Check, CircleAlert, CircleCheck, CodeXml, House,
  Info, RotateCcw, ShieldCheck, Sparkles, Wallet, X,
} from 'lucide-react';
import { cash } from '../src/components/planning/display.js';
import { previewPurchase } from './check.js';
import mark from './icon.svg';
import './style.css';

const defaults = { price: '650', balance: '900', rent: '300' };
const questions = { why: 'Explain the result', next: 'What could I change?', wait: 'What if I wait?' };

function Phone() {
  return <div className="device" aria-hidden="true">
    <div className="shadow" />
    <div className="back"><div className="camera"><i /><i /><i /></div><div className="stamp" /></div>
    <div className="front"><div className="glass"><div className="island" /></div></div>
  </div>;
}

function Ask({ outcome }) {
  const [current, setCurrent] = useState(null);
  const [pending, setPending] = useState(false);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState(false);
  const reply = useRef(null);
  useEffect(() => {
    if (current && !pending) reply.current?.scrollIntoView({ block: 'nearest' });
  }, [current, pending]);
  async function ask(question) {
    if (pending) return;
    setCurrent(question);
    setError(false);
    if (answers[question]) return;
    setPending(true);
    try {
      const response = await fetch('/api/explain?' + new URLSearchParams({ outcome, question }),
        { credentials: 'omit', signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data.answer) throw new Error();
      setAnswers((before) => ({ ...before, [question]: data.answer }));
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="assistant" aria-label="Ask BudgetBrain">
      <div className="ask-top">
        <div className="ask-title">
          <span className="ask-icon"><Sparkles size={23} /></span>
          <div><h2>Ask BudgetBrain</h2><p>AI sees the scenario only. Your amounts stay here.</p></div>
        </div>
        <div className="questions">
          {Object.entries(questions).map(([key, text]) => (
            <button type="button" key={key} onClick={() => ask(key)} disabled={pending}
              aria-pressed={key === current}>{text}<ArrowUpRight size={15} /></button>
          ))}
        </div>
      </div>
      <div aria-live="polite">
        {current && <div ref={reply} className="reply">
          {pending ? <p>Thinking through the timing…</p> : error
            ? <p>AI is unavailable right now. Your calculation still works. <button type="button" onClick={() => ask(current)}>Retry</button></p>
            : <><p>{answers[current]}</p><small>AI explanation · May contain mistakes</small></>}
          {!pending && <button className="close" aria-label="Close explanation" onClick={() => setCurrent(null)}><X size={17}/></button>}
        </div>}
      </div>
    </section>
  );
}

function NumberField({ name, label, values, change, children }) {
  return <label className={name}>
    <span>{children}{label}</span>
    <span className="currency">$<input aria-label={label} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
      value={values[name]} onFocus={(event) => event.target.select()}
      onChange={(event) => change(name, event.target.value)} /></span>
  </label>;
}

function Verdict({ result, price, balance, rent }) {
  if (!result) return <section className="verdict empty" role="status"><Info size={30} /><h2>Check the amounts</h2><p>Enter a phone price and rent above $0, and a balance of $0 or more. Use whole dollars up to $9,999.</p></section>;
  const short = result.recoveryGap > 0;
  const gap = result.recoveryGap;
  const message = {
    short: 'After buying the phone, you’d have ' + cash(result.left) + ' towards tomorrow’s ' + cash(rent) + ' rent.',
    room: 'You could pay rent tomorrow and have ' + cash(result.remainingGuiltFree) + ' left until payday.',
    exact: 'The phone and rent would use your entire balance. There’s no buffer until payday.',
    cash: 'The phone alone costs more than your balance. Rent is due tomorrow too.',
    rent: 'Even without the phone, rent is ' + cash(rent - balance) + ' more than your balance.',
  }[result.outcome];
  return (
    <section className={'verdict ' + (short ? 'negative' : result.outcome)} aria-label="Purchase result">
      <div className="verdict-top"><span className="eyebrow">After this purchase</span>
        <span className="badge">{short || result.outcome === 'exact' ? <CircleAlert size={15} /> : <CircleCheck size={15} />}
          {short ? 'Rent at risk' : result.outcome === 'exact' ? 'No buffer' : 'Rent covered'}</span></div>
      <div role="status" className="verdict-text">
        <h2>{short ? cash(gap) + ' short' : cash(result.remainingGuiltFree) + ' left'}</h2>
        <p>{message}</p>
      </div>
      <div className="rows">
        <div><span>Balance today</span><strong>{cash(balance)}</strong></div>
        <div><span>New phone</span><strong>−{cash(price)}</strong></div>
        <div><span>Rent tomorrow</span><strong>−{cash(rent)}</strong></div>
        <div className="total"><span>Left after rent</span><strong>{short ? '−' + cash(gap) : cash(result.remainingGuiltFree)}</strong></div>
      </div>
      <div className="limit"><ShieldCheck size={19} /> <span>Safe to spend today</span><strong>{cash(result.safe)}</strong></div>
    </section>
  );
}

function Preview() {
  const [values, setValues] = useState(defaults);
  const { price, balance, rent } = Object.fromEntries(Object.entries(values).map(([k, value]) => [k, Number(value)]));
  const valid = values.balance !== '' && rent > 0 && price > 0;
  const result = valid ? previewPurchase(balance, rent, price) : null;
  const max = Math.max(1200, Math.ceil(price / 100) * 100);
  function change(name, value) {
    if (/^\d{0,4}$/.test(value)) setValues({ ...values, [name]: value.replace(/^0+(?=\d)/, '') });
  }
  const props = { values, change };
  return (
    <>
      <header><nav>
        <div className="brand"><img src={mark} alt="" width="38" height="38" />BudgetBrain</div>
        <div className="demo-tag">Interactive demo</div>
        <a href="https://github.com/robin-mahato112/budgetbrain" aria-label="View source code on GitHub" target="_blank" rel="noreferrer">
          <CodeXml size={18}/><span>View code</span><ArrowUpRight size={15}/></a>
      </nav></header>
      <main>
        <div className="intro">
          <div><h1>Can I afford this phone?</h1>
            <p>Try a different price or edit the sample amounts. See what’s left after rent.</p></div>
          <div className="payday"><CalendarDays size={17}/> Payday in 5 days</div>
        </div>
        <div className="panels">
          <section className="inputs" aria-label="Sample budget">
            <div className="input-head">
              <span className="eyebrow">Purchase check</span>
              <button className="reset" onClick={() => setValues({ ...defaults })}><RotateCcw size={15} />Reset</button>
            </div>
            <div className="product"><Phone/><NumberField name="price" label="New phone" {...props} /></div>
            <div className="slider">
              <input aria-label="Phone price slider" type="range" min="1" max={max} step="1" value={price || 1}
                style={{ '--fill': (price - 1) / (max - 1) * 100 + '%' }} onChange={(e) => change('price', e.target.value)} />
              <div className="presets">
                {[500, 600, 650, 800].map((amount) =>
                  <button key={amount} type="button" aria-pressed={amount === price} onClick={() => change('price', String(amount))}>
                    {amount === price && <Check size={14} />}{cash(amount)}
                  </button>)}
              </div>
            </div>
            <div className="amounts">
              <NumberField name="balance" label="Balance today" {...props}><Wallet size={17}/></NumberField>
              <NumberField name="rent" label="Rent tomorrow" {...props}><House size={17}/></NumberField>
            </div>
          </section>
          <Verdict result={result} price={price} balance={balance} rent={rent} />
        </div>
        {result && <Ask key={result.outcome} outcome={result.outcome} />}
        <footer><span>Fictional example · All amounts in AUD</span><span>Budgeting estimate only. No card or bank connection.</span></footer>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<Preview/>);
