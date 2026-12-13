import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight, CalendarDays, Check, CircleAlert, CircleCheck, House,
  Info, RotateCcw, Send, ShieldCheck, Sparkles, Wallet, X,
} from 'lucide-react';
import { cash } from '../src/components/planning/display.js';
import { previewPurchase } from './check.js';
import { answerQuestion } from './assistant.js';
import mark from './icon.svg';
import './style.css';
import Payday from './Payday.jsx';

const defaults = { price: '650', balance: '900', rent: '300' };
const questions = { why: 'Explain the result', next: 'What could I change?', wait: 'What if I wait?' };

function Phone() {
  return <div className="device" aria-hidden="true">
    <div className="shadow" />
    <div className="back"><div className="camera"><i /><i /><i /></div><div className="stamp" /></div>
    <div className="front"><div className="glass"><div className="island" /></div></div>
  </div>;
}

function Ask({ outcome, plan, change }) {
  const [input, setInput] = useState('');
  const [response, setResponse] = useState(null);
  const reply = useRef(null);
  useEffect(() => {
    if (response) reply.current?.scrollIntoView({ block: 'nearest' });
  }, [response]);

  async function ask(prompt) {
    if (!prompt.trim()) return;
    const answer = answerQuestion(prompt.trim(), plan);
    setResponse(answer);
    setInput('');
    // Optional cloud expansion only uses a fixed prompt ID and scenario code.
    if (import.meta.env.VITE_DEMO_GATEWAY_ENABLED !== 'true' || !Object.hasOwn(questions, answer.intent)) return;
    try {
      const res = await fetch('/api/explain?' + new URLSearchParams({ outcome, question: answer.intent }),
        { credentials: 'omit', signal: AbortSignal.timeout(20000) });
      if (!res.ok) return;
      const data = await res.json();
      if (data.answer) setResponse((previous) => previous === answer ? { ...answer, extra: data.answer } : previous);
    } catch {
      // The on-device answer remains available offline.
    }
  }
  return (
    <section className="assistant" aria-label="Ask BudgetBrain">
      <div className="ask-top">
        <div className="ask-title">
          <span className="ask-icon"><Sparkles size={23} /></span>
          <div><h2>Ask BudgetBrain</h2><p>On-device AI · Your amounts stay in this browser.</p></div>
        </div>
        <div className="questions">
          {Object.entries(questions).map(([key, text]) => (
            <button type="button" key={key} onClick={() => ask(text)}
              aria-pressed={key === response?.intent}>{text}<ArrowUpRight size={15} /></button>
          ))}
        </div>
      </div>
      <form className="ask-form" onSubmit={(event) => { event.preventDefault(); ask(input); }}>
        <input aria-label="Ask a budget question" placeholder="What if the phone cost $520?" maxLength={160} autoComplete="off"
          value={input} onChange={(event) => setInput(event.target.value)} />
        <button type="submit" disabled={!input.trim()} aria-label="Ask question"><Send size={17} /></button>
      </form>
      <div aria-live="polite">
        {response && <div ref={reply} className="reply">
          <p>{response.text}</p>
          {response.change && <button className="apply" onClick={() => change(response.change.name, String(response.change.value))}>{response.change.label}</button>}
          {response.extra && <p>AI suggestion · {response.extra}</p>}
          <small>AI identifies the question. BudgetBrain calculates the figures.</small>
          <button className="close" aria-label="Close answer" onClick={() => setResponse(null)}><X size={17}/></button>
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
        <a href="#payday"><CalendarDays size={18}/><span>Payday plan</span><ArrowUpRight size={15}/></a>
      </nav></header>
      <main>
        <div className="intro">
          <div><h1>Can I afford this phone?</h1>
            <p>Change the phone price or edit the sample budget to see what’s left after rent.</p></div>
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
        {result && <Ask key={[balance, rent, price].join('/')} outcome={result.outcome} plan={{ balance, rent, price }} change={change} />}
        <footer><span>Fictional example · All amounts in AUD</span><span>Budgeting estimate only. No card or bank connection.</span></footer>
      </main>
    </>
  );
}

function Demo() {
  const [phone, setPhone] = useState(window.location.hash === '#phone');
  useEffect(() => {
    const navigate = () => {
      setPhone(window.location.hash === '#phone');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    document.title = (phone ? 'Can I afford this phone?' : 'Will I make it to payday?') + ' · BudgetBrain';
  }, [phone]);
  return <><Payday hidden={phone}/>{phone && <Preview/>}</>;
}

createRoot(document.getElementById('root')).render(<Demo/>);
