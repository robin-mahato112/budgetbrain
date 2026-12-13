import React, { useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Send, Sparkles, X } from 'lucide-react';
import { answerCoach } from './coach.js';
import './coach.css';

export default function Coach({ plan, result, simulate, apply }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  const input = useRef(null);
  const reply = useRef(null);
  const prompts = [
    plan.cancelled ? 'Restore my shift' : 'What if I lose my shift?',
    'When will I run out?',
    'Daily limit?',
    'How can I recover?',
  ];
  // Derive the answer from the live plan so a pending “apply” action always
  // matches the current figures, even after an edit elsewhere on the page.
  const answer = useMemo(() => answerCoach(question, { plan, result, simulate }), [question, plan, result, simulate]);

  function ask(text) {
    setQuestion(text.trim());
    setDraft('');
    requestAnimationFrame(() => reply.current?.scrollIntoView?.({ block: 'nearest' }));
  }

  function clear() {
    setQuestion('');
    input.current?.focus({ preventScroll: true });
  }

  return (
    <section className="bb-coach" aria-label="Ask BudgetBrain">
      <div className="bb-coach-top">
        <div className="bb-coach-title">
          <span><Sparkles size={22} aria-hidden="true"/></span>
          <div>
            <h2>Ask BudgetBrain</h2>
            <p>On-device AI · Your questions stay here.</p>
          </div>
        </div>
        <div className="bb-coach-prompts">
          {prompts.map(text => (
            <button key={text} type="button" aria-pressed={text === question} onClick={() => ask(text)}>
              {text}<ArrowUpRight size={15} aria-hidden="true"/>
            </button>
          ))}
        </div>
      </div>
      <form onSubmit={event => { event.preventDefault(); if (draft.trim()) ask(draft); }}>
        <input aria-label="Ask a payday question" placeholder="What if I work 3 hours?" maxLength={160}
          ref={input} autoComplete="off" spellCheck={false} value={draft} onChange={event => setDraft(event.target.value)} />
        <button type="submit" disabled={!draft.trim()} aria-label="Ask question"><Send size={17} aria-hidden="true"/></button>
      </form>
      <div ref={reply} className="bb-coach-answer" role="status" aria-atomic="true">
        <div>
          <strong>{question || 'Worth checking'}</strong>
          <p>{answer.text}</p>
        </div>
        {answer.patch && <button type="button" className="bb-coach-apply"
          onClick={() => { apply(answer.patch); setQuestion(''); }}>{answer.label}</button>}
        {question && <button type="button" className="bb-coach-close" aria-label="Close answer" onClick={clear}>
          <X size={17} aria-hidden="true"/>
        </button>}
      </div>
    </section>
  );
}
