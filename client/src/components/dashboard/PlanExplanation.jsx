import { useState } from 'react';
import { chatService } from '../../services/chatService';
import { formatCurrency } from '../../utils/formatCurrency';

export default function PlanExplanation({ state }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const money = amount => formatCurrency(amount, { currency: state.currency, decimals: 2 });
  const summary = { currency: state.currency, currentBalance: state.availableBalance, billsDueByPayday: state.upcomingObligationsTotal, safetyBuffer: state.safetyBuffer, safeToSpend: state.safeToSpend };
  async function requestNarration() {
    if (pending) return;
    setPending(true);
    setMessage('');
    try {
      const { explanation } = await chatService.explainSafeToSpend(summary);
      setMessage(explanation);
    } catch (error) {
      setMessage(error.response?.data?.error?.code === 'PLAN_CHANGED'
        ? 'Your plan changed. Refresh to see your new breakdown.'
        : 'AI wording is unavailable right now. Your calculation is shown above.');
    } finally { setPending(false); }
  }
  return <details className="plan-explanation">
    <summary className="hero-explain">Explain this</summary>
    <div className="mode-guidance">
      <p>Your balance is {money(state.availableBalance)}. Your plan reserves {money(state.upcomingObligationsTotal)} for bills by payday and {money(state.safetyBuffer)} for your safety buffer.
        {' '}{state.safeToSpend < 0 ? `You are short by ${money(-state.safeToSpend)}.` : `${money(state.safeToSpend)} remains to spend.`}</p>
      {state.aiNarrationAvailable && <>
        <p>For optional AI wording, share the currency and four amounts above with Groq.</p>
        <button type="button" className="hero-explain" onClick={requestNarration} disabled={pending}>{pending ? 'Requesting AI wording…' : 'Share these totals with Groq'}</button>
        {message && <p role="status">{message}</p>}
      </>}
    </div>
  </details>;
}
