import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { derive, seal, openBudget } from '../client/src/local/vault.js';
import { emptyBudget, sampleBudget } from '../client/src/local/state.js';

test('each device save has a fresh IV and can only reopen with its passphrase', async () => {
  const password = randomUUID();
  const keys = await derive(password);
  const personal = emptyBudget('Private test budget');
  const first = await seal(personal, keys);
  const next = await seal(personal, keys);
  assert.equal(keys.key.extractable, false);
  assert.notEqual(next.iv, first.iv);
  assert.notEqual(next.ciphertext, first.ciphertext);
  assert.deepEqual((await openBudget(first, password)).state, personal);
  await assert.rejects(openBudget(first, randomUUID()), /Could not unlock/);
  await assert.rejects(openBudget({ ...first, ciphertext: next.ciphertext }, password), /Could not unlock/);
});

test('sample budgets, incomplete exports and weak passphrases are rejected', async () => {
  const password = randomUUID();
  await assert.rejects(derive('too short'), /12 to 256/);
  await assert.rejects(openBudget({}, password), /encrypted backup/);
  const sample = await seal(sampleBudget(), await derive(password));
  await assert.rejects(openBudget(sample, password), /Could not unlock/);
});
