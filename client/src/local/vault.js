// Only the encrypted envelope goes into IndexedDB or the backup file. The
// non-exportable AES key belongs to the currently unlocked tab.
const encode = text => new TextEncoder().encode(text);
const tag = 'BudgetBrain.local.v1';
const aad = encode(tag);
const random = length => crypto.getRandomValues(new Uint8Array(length));
const decode = value => Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
function base64(bytes) {
  const view = new Uint8Array(bytes);
  const chunks = [];
  for (let i = 0; i < view.length; i += 8192) chunks.push(String.fromCharCode(...view.subarray(i, i + 8192)));
  return btoa(chunks.join(''));
}

export async function derive(passphrase, salt = base64(random(16))) {
  if (typeof passphrase !== 'string' || passphrase.trim().length < 12 || passphrase.length > 256) {
    throw new Error('Use a passphrase with 12 to 256 characters.');
  }
  const material = await crypto.subtle.importKey('raw', encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({
    name: 'PBKDF2', hash: 'SHA-256', salt: decode(salt), iterations: 600000,
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, salt };
}

export async function seal(data, { key, salt }) {
  const iv = random(12);
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, encode(JSON.stringify(data)));
  return { format: tag, salt, iv: base64(iv), ciphertext: base64(bytes) };
}

export async function openBudget(envelope, passphrase) {
  if (envelope?.format !== tag || typeof envelope.ciphertext !== 'string' ||
      envelope.salt?.length !== 24 || envelope.iv?.length !== 16) throw new Error('Choose a BudgetBrain encrypted backup.');
  const keys = await derive(passphrase, envelope.salt);
  try {
    const bytes = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: decode(envelope.iv), additionalData: aad,
    }, keys.key, decode(envelope.ciphertext));
    const state = JSON.parse(new TextDecoder().decode(bytes));
    if (state.version !== 1 || state.user?._id !== 'private' || !state.preferences ||
        !['transactions', 'documents', 'schedules', 'shifts', 'goals', 'debts', 'budgets'].every(k => Array.isArray(state[k]))) {
      throw new Error();
    }
    return { keys, state };
  } catch {
    throw new Error('Could not unlock. Check the passphrase and that your backup is intact.');
  }
}

// Compare the previous IV and write in one IndexedDB transaction. Two tabs
// cannot silently overwrite one another, even after a password change.
function access(write, expected, next) {
  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new Error('Could not access this browser’s storage. Allow site data and check available space.'));
    const request = indexedDB.open('BudgetBrain', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('vault');
    request.onerror = request.onblocked = unavailable;
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('vault', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('vault');
      const read = store.get('personal');
      let conflict = false;
      read.onsuccess = () => {
        if (!write) return;
        if ((read.result?.iv ?? null) !== expected) {
          conflict = true;
          tx.abort();
        } else if (next) store.put(next, 'personal');
        else store.delete('personal');
      };
      tx.oncomplete = () => { db.close(); resolve(read.result); };
      tx.onabort = () => {
        db.close();
        if (conflict) reject(new Error('Your budget changed in another tab. Reload and unlock it before editing.'));
        else unavailable();
      };
    };
  });
}
export const readVault = () => access(false);
export const updateVault = (expected, next) => access(true, expected, next);
