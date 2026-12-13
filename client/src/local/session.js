import { emptyBudget, sampleBudget, insightsFor } from './state.js';
import { derive, seal, openBudget, readVault, updateVault } from './vault.js';

let current;
const newSession = (state, keys = null, envelope = null) => {
  current = { state, keys, envelope, queue: Promise.resolve(), revision: crypto.randomUUID() };
  return profile(state);
};
export const profile = state => ({ ...state.user, preferences: { ...state.preferences } });
export const lock = () => { current = null; };
export const startSample = () => newSession(sampleBudget());
export const hasVault = async () => Boolean(await readVault());

const requireSession = session => {
  if (!session || session !== current) throw new Error('This budget has been locked. Open it again to continue.');
};
let source;
export const channelId = () => source ??= crypto.randomUUID();
const notify = () => {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('budgetbrain-change');
  channel.postMessage(channelId());
  channel.close();
};
export async function createBudget(name, passphrase) {
  const keys = await derive(passphrase);
  const state = emptyBudget(name.trim() || 'My budget');
  const envelope = await seal(state, keys);
  await updateVault(null, envelope);
  notify();
  return newSession(state, keys, envelope);
}

export async function unlock(passphrase, backup) {
  let envelope = backup ?? await readVault();
  const { state, keys } = await openBudget(envelope, passphrase);
  // Validate that the decrypted workspace renders before installing a backup.
  insightsFor(state);
  if (backup) {
    envelope = await seal(state, keys);
    await updateVault(null, envelope);
    notify();
  }
  return newSession(state, keys, envelope);
}

// Reads and edits run in issue order. Commit a draft only after durable storage
// succeeds, and never let a result from an old session reach the next one.
export function transact(work, write = false) {
  const session = current;
  if (!session) return Promise.reject(new Error('Open a budget first.'));
  const result = session.queue.then(async () => {
    requireSession(session);
    const state = structuredClone(session.state);
    const answer = await work(state, session.revision);
    requireSession(session);
    if (write) {
      if (session.keys) {
        const envelope = await seal(state, session.keys);
        requireSession(session);
        await updateVault(session.envelope.iv, envelope);
        session.envelope = envelope;
        notify();
        requireSession(session);
      }
      session.revision = crypto.randomUUID();
      session.state = state;
    }
    return structuredClone(answer);
  });
  session.queue = result.catch(() => {});
  return result;
}

export async function encryptedBackup() {
  const session = current;
  requireSession(session);
  await session.queue;
  requireSession(session);
  if (!session.envelope) throw new Error('Open a personal budget first.');
  return JSON.stringify(session.envelope);
}

export async function removeBudget(passphrase) {
  const session = current;
  requireSession(session);
  const previous = session.envelope;
  await openBudget(previous, passphrase);
  requireSession(session);
  await updateVault(previous.iv, null);
  if (current === session) lock();
  notify();
}

export async function changePassphrase(previous, next) {
  const session = current;
  await transact(async state => {
    await openBudget(session.envelope, previous);
    const keys = await derive(next);
    const envelope = await seal(state, keys);
    requireSession(session);
    await updateVault(session.envelope.iv, envelope);
    session.keys = keys;
    session.envelope = envelope;
    notify();
  });
}
