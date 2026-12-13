import { createHash } from 'node:crypto';
import { csvKeyFactory as keyFactory, parseTransactionCsv as parseCsv } from './csv.js';

export { categorizeTransaction, cleanCategory, isUnclearDescription } from './csv.js';

// Preserve SHA-256 identities for existing database rows. Local ledgers use the
// shared parser's deterministic JSON identities directly, without Node APIs.
const sha256 = key => createHash('sha256').update(key).digest('hex');
export const csvKeyFactory = () => keyFactory(sha256);
export const parseTransactionCsv = (text, userId) => parseCsv(text, userId, sha256);
