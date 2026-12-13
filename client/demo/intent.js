// A small supervised text classifier. Fit once on local examples, never on user
// data. Numbers are placeholders. The separate forecast engine does the maths.
const examples = {
  why: [
    'explain the result', 'why am I short', 'what does this mean', 'is my rent covered',
    'can I afford this phone', 'why is my rent at risk', 'do I have enough to buy it',
    'can I buy the phone', 'is it safe to buy now', 'what is left after rent', 'show the maths', 'why',
    'how is this calculated', 'can I still cover the bill', 'can I still pay rent', 'how short will I be', 'can I afford it with rent due',
  ],
  next: [
    'what could I change', 'what should I do', 'what could I do instead', 'how much cheaper', 'what are my options',
    'how can I fix this', 'how much should I cut the price', 'how can I avoid a shortfall',
    'how can I cover rent', 'how can I save money', 'how do I get it cheaper', 'find a cheaper phone', 'how to reduce the cost', 'any alternatives',
  ],
  wait: [
    'what if I wait', 'wait for payday', 'should I delay the purchase', 'until I get paid',
    'buy later', 'what changes after payday', 'hold off until payday', 'postpone buying it',
  ],
  limit: [
    'how much can I spend', 'maximum safe phone price', 'my spending limit', 'safe to spend',
    'what is my budget', 'how much can I afford', 'highest price', 'most I can pay for a phone',
    'what is the most I can spend safely before payday', 'how much is available before payday', 'how much after rent', 'what is the max', 'what price can I pay',
  ],
  daily: [
    'what is my daily spending budget', 'how much can I spend per day', 'daily until I get paid', 'how much per day', 'what is my daily limit', 'each day until payday',
    'how many dollars per day', 'daily spending', 'spread over the remaining days', 'daily budget',
  ],
  price: [
    '#', 'what if the phone was #', 'spend #', 'buy it for #', 'price of #',
    'it costs # can I cover rent', 'what if it costs # instead', 'pay # for the phone', 'can I afford #', '# phone',
    'buy a # phone', 'afford a phone for # and cover rent', 'change the price to #',
  ],
  rent: [
    'what if rent was #', '# rent', 'change rent to #', 'rent costs # instead',
    'my landlord charges #', 'pay # for rent tomorrow', 'the rent goes up to #',
  ],
  balance: [
    'if my balance was #', '# in my account', 'have # left', 'start with #',
    '# in the bank', 'change my starting balance to #', 'I have # cash instead',
  ],
  other: [
    'what is the weather', 'what time is it', 'what day is it', 'phone specifications', 'what brand is this phone', 'how much is bitcoin',
    'when is rent due', 'when is payday', 'how many days until payday', 'buy a car', 'which phone is best',
    'get a loan', 'invest my money', 'what is the stock price', 'exchange rates', 'tell me a joke',
  ],
};

const stop = new Set(('a an the i me am my it this that is are was were be do does will can ' +
  'could would if to of in at for on with have had please you and or').split(' '));

function features(text) {
  const tokens = text.toLowerCase()
    .replace(/\b(how|what) about\b/g, '').replace(/\b(waited|waiting)\b/g, 'wait')
    .replace(/\b(have|had|got)\s+(?:only )?(?=(?:aud|\$|\d|#))/g, 'balance ')
    .replace(/\bsafely\b/g, 'safe').replace(/\b(buying|purchase)\b/g, 'buy')
    .replace(/\bhow much\b/g, 'howmuch')
    .replace(/\b(?:per|each|a|every) day\b/g, 'daily')
    .replace(/\bpay day\b/g, 'payday').replace(/\bspent\b/g, 'spend')
    .replace(/\b(?:maximum|highest)\b/g, 'max').replace(/\b(?:costs|costing)\b/g, 'cost')
    .replace(/\b(?:aud|dollars?|bucks)\b/g, '').replace(/\d[\d,.]*/g, '#')
    .match(/[a-z]+|#/g) || [];
  // Bind the amount to the hypothetical before the follow-up question.
  // “Spend $X, can I pay rent?” and “Rent is $X, can I buy it?” differ.
  const split = tokens.indexOf('#');
  const end = split < 0 ? -1 : tokens.findIndex((word, i) =>
    i > split && ['and', 'will', 'can', 'could', 'would', 'do', 'does', 'should', 'how'].includes(word));
  const words = (end < 0 ? tokens : tokens.slice(0, end)).filter(word => !stop.has(word));
  return new Set([...words, ...words.slice(1).map((word, i) => words[i] + ' ' + word)]);
}

export function fitIntents(training) {
  // Binary term frequency with smoothed inverse document frequency. Keep unseen
  // words in the query norm so one familiar word in an unrelated query scores low.
  const corpus = Object.entries(training).flatMap(([intent, phrases]) =>
    phrases.map(phrase => ({ intent, terms: features(phrase) })));
  const frequency = new Map();
  for (const { terms } of corpus) {
    for (const term of terms) frequency.set(term, (frequency.get(term) || 0) + 1);
  }
  function weight(term) {
    const idf = 1 + Math.log((corpus.length + 1) / (1 + (frequency.get(term) || 0)));
    // Amount slots and time units are important even when frequent.
    const scale = term === '#' || term === 'daily' ? 2 : term.includes(' ') ? 0.3 : 1;
    return idf ** 2 * scale;
  }
  const norm = terms => Math.sqrt([...terms].reduce((sum, term) => sum + weight(term), 0));
  for (const row of corpus) row.norm = norm(row.terms);

  return function classify(text) {
    if (typeof text !== 'string' || text.length > 300) return 'other';
    const terms = features(text.replaceAll('#', ' '));
    const size = norm(terms);
    if (!size) return 'other';
    let best = 0.37;
    let result = 'other';
    // Nearest neighbour by cosine similarity. A hypothetical amount is needed
    // for an edit, while explanations can still refer to an existing figure.
    for (const row of corpus) {
      if (row.terms.has('#') && !terms.has('#')) continue;
      let dot = 0;
      for (const term of row.terms) if (terms.has(term)) dot += weight(term);
      const score = dot / (size * row.norm);
      if (score > best) {
        best = score;
        result = row.intent;
      }
    }
    return result;
  };
}

export const classifyQuestion = fitIntents(examples);
