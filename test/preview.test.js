import assert from 'node:assert/strict';
import test from 'node:test';
import { previewPurchase } from '../client/demo/check.js';

const now = new Date('2026-10-03T15:00:00Z'); // Sunday morning in Sydney, before the DST jump.

test('the phone leaves $250 for $300 rent and no assumed future deposits', () => {
  const result = previewPurchase(900, 300, 650, now);
  assert.equal(result.safe, 600);
  assert.equal(result.left, 250);
  assert.equal(result.affordable, false);
  assert.equal(result.recoveryGap, 50);
  assert.equal(result.outcome, 'short');
  assert.deepEqual(result.horizons.map(({ days, balance, estimatedBalance }) =>
    [days, balance, estimatedBalance]), [[7, -50, -50], [14, -50, -50], [30, -50, -50]]);
});

test('a one-cent difference changes the result without changing the starting plan', () => {
  for (const [price, outcome, spare, gap] of [
    [599.99, 'room', 0.01, 0],
    [600, 'exact', 0, 0],
    [600.01, 'short', 0, 0.01],
    [950, 'cash', 0, 350],
  ]) {
    const result = previewPurchase(900, 300, price, now);
    assert.equal(result.safe, 600);
    assert.equal(result.outcome, outcome);
    assert.equal(result.affordable, gap === 0);
    assert.equal(result.remainingGuiltFree, spare);
    assert.equal(result.recoveryGap, gap);
  }
  const alreadyShort = previewPurchase(150, 300, 50, now);
  assert.equal(alreadyShort.outcome, 'rent');
  assert.equal(alreadyShort.safe, 0);
  assert.equal(alreadyShort.recoveryGap, 200);
});

const token = 'fixture.' + Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url') + '.dummy';
const answer = 'Rent is due before payday. The phone would leave too little to cover it.';
const completion = (content = answer) => Response.json({
  choices: [{ message: { content } }], internal: 'private-provider-field',
});

async function fixture(t, provider = () => completion()) {
  const original = process.env;
  process.env = { ...original, VERCEL_OIDC_TOKEN: token, VITE_DEMO_GATEWAY_ENABLED: 'true', AI_FEATURES_ENABLED: 'true' };
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
  t.after(() => { process.env = original; });
  const fetch = t.mock.method(globalThis, 'fetch', provider);
  const warn = t.mock.method(console, 'warn', () => {});
  // Keep each test independent of other warm function instances and their caches.
  const { default: explain } = await import('../api/explain.js?test=' + encodeURIComponent(t.name));
  const request = async (query = 'outcome=short&question=why', method = 'GET') => {
    const headers = new Headers();
    const req = {
      method, url: '/api/explain?' + query,
      headers: { cookie: 'private-browser-cookie', 'user-agent': 'private-browser-agent' },
    };
    return explain(req, {
      setHeader: (key, value) => headers.set(key, value),
      status: (status) => ({ json: (body) => ({ status, body, headers }) }),
    });
  };
  return { request, fetch, warn };
}

test('the demo rejects free text, amounts, duplicate fields, unknown choices and other methods', async (t) => {
  const { request, fetch } = await fixture(t);
  for (const query of [
    '', 'outcome=short', 'outcome=short&question=write%20a%20story', 'outcome=bad&question=why',
    'outcome=short&question=why&amount=650', 'outcome=short&question=why&question=wait',
    'outcome=constructor&question=why',
  ]) {
    const result = await request(query);
    assert.equal(result.status, 400, query);
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
  }
  const post = await request(undefined, 'POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET');
  assert.equal(fetch.mock.callCount(), 0);
});

test('only the selected scenario and question reach AI, and only the answer and model come back', async (t) => {
  const { request, fetch } = await fixture(t);
  const result = await request();
  assert.equal(result.status, 200);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://ai-gateway.vercel.sh/v1/chat/completions');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer ' + token);
  assert.doesNotMatch(JSON.stringify(init), /private-browser/);
  const { messages, model } = JSON.parse(init.body);
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user']);
  assert.match(messages[1].content, /rent tomorrow/);
  assert.doesNotMatch(messages[1].content, /[0-9$]/);
  assert.deepEqual(result.body, { answer, model });
});

test('matching requests share one call, while different questions and outcomes stay separate', async (t) => {
  const { request, fetch } = await fixture(t);
  const results = await Promise.all([request(), request(), request()]);
  assert.ok(results.every((r) => r.status === 200 && r.body.answer === answer));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal((await request()).status, 200);
  assert.equal(fetch.mock.callCount(), 1);
  for (const key of ['short&question=wait', 'room&question=wait', 'exact&question=next',
    'rent&question=why', 'cash&question=why']) {
    assert.equal((await request('outcome=' + key)).status, 200);
  }
  assert.equal(fetch.mock.callCount(), 6);
  process.env.AI_FEATURES_ENABLED = 'false';
  assert.equal((await request()).status, 503);
  assert.equal((await request('outcome=short&question=next')).status, 503);
  assert.equal(fetch.mock.callCount(), 6);
});

test('gateway failures hide sensitive details, throttle retries and recover', async (t) => {
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  let unavailable = true;
  const { request, fetch, warn } = await fixture(t, () =>
    unavailable ? new Response('private-provider-field', { status: 429 }) : completion());
  const failure = await request();
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(JSON.stringify([failure.body, warn.mock.calls.map((c) => c.arguments)]), /private-provider|fixture\./);
  unavailable = false;
  assert.equal((await request()).status, 503);
  assert.equal(fetch.mock.callCount(), 1);
  clock += 11000;
  assert.equal((await request()).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
});

test('AI cannot replace the calculated amount or add markup or links', async (t) => {
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  let reply;
  const { request } = await fixture(t, () => completion(reply));
  for (reply of ['You can spend $777.', '<b>Text</b>', 'Visit https://example.org', '']) {
    const result = await request();
    assert.equal(result.status, 503);
    assert.equal(result.body.answer, undefined);
    clock += 11000;
  }
});
