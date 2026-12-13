import { getVercelOidcToken } from '@vercel/oidc';

// The public demo accepts only these fixed situations and questions. Neither
// free text nor amounts, account identifiers or request metadata go to the model.
const outcomes = {
  short: 'Buying the phone now leaves too little cash for rent tomorrow.',
  exact: 'Buying the phone now leaves precisely the rent owed tomorrow and nothing for other expenses until payday.',
  room: 'Buying the phone now leaves enough for rent tomorrow and some money until payday. Other costs are unknown.',
  cash: 'The phone costs more than the entire balance, even before accounting for rent tomorrow.',
  rent: 'The starting balance is already too low for rent tomorrow. Buying the phone would make this worse.',
};
const questions = {
  why: 'Explain the result and the difference between the account balance and what is available for the phone.',
  wait: 'What would waiting until payday change? The pay amount and later bills are unknown. Do not assume it will be affordable then.',
  next: 'Give one specific, realistic option for protecting rent, explaining the trade-off.',
};
const model = 'nvidia/nemotron-3.5-lightning-free';
const cache = new Map();
const inflight = new Map();
let retryAt = 0;

async function generate(outcome, question) {
  const token = await getVercelOidcToken();
  if (!token) throw new Error('missing identity');
  const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: 180, reasoning_effort: 'none',
      messages: [
        { role: 'system', content: 'You explain fictional budgeting situations to someone considering a phone. Use two short, natural sentences in Australian English, no more than 42 words. Speak directly to them. No headings, no Markdown, no digits or dollar amounts. The app already displays the calculation. Do not invent costs, dates or income. Never suggest borrowing or give investment advice.' },
        { role: 'user', content: 'The next payday is after rent is due. ' + outcomes[outcome] + ' ' + questions[question] },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('gateway status ' + response.status);
  const json = await response.json();
  const answer = json.choices?.[0]?.message?.content?.trim();
  if (!answer || answer.length > 520 || /[<>$\d]|https?:/i.test(answer)) throw new Error('unsuitable response');
  return { answer, model };
}

export default async function explain(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Use GET.' });
  }
  const params = new URL(req.url, 'https://localhost').searchParams;
  const outcome = params.get('outcome');
  const question = params.get('question');
  if (params.size !== 2 || !Object.hasOwn(outcomes, outcome) || !Object.hasOwn(questions, question)) {
    return res.status(400).json({ error: 'Choose a demo question and result.' });
  }
  if (process.env.VITE_DEMO_GATEWAY_ENABLED !== 'true' || process.env.AI_FEATURES_ENABLED === 'false') return res.status(503).json({ error: 'AI is disabled.' });
  const key = outcome + '/' + question;
  let entry = cache.get(key);
  if (!entry || entry.expires < Date.now()) {
    if (Date.now() < retryAt) return res.status(503).json({ error: 'Please retry shortly.' });
    try {
      if (!inflight.has(key)) {
        inflight.set(key, generate(outcome, question).finally(() => inflight.delete(key)));
      }
      const data = await inflight.get(key);
      entry = { data, expires: Date.now() + 3600000 };
      cache.set(key, entry);
    } catch (err) {
      retryAt = Date.now() + 10000;
      // Only report a numeric gateway status, never provider payloads or credentials.
      const code = /^gateway status (\d{3})$/.exec(err.message)?.[1];
      console.warn('Demo explanation unavailable', code ?? (err.message === 'unsuitable response' ? 'format' : 'request'));
      return res.status(503).json({ error: 'AI is temporarily unavailable.' });
    }
  }
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  return res.status(200).json(entry.data);
}
