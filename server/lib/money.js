// Decimal database/API values are converted at the boundary. Arithmetic uses cents.
// Parsing decimal text avoids floating-point multiplication (e.g. 1.005 * 100).
export function toCents(value = 0) {
  const text = String(value ?? 0).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new TypeError('Invalid decimal money value');
  const fraction = match[3] || '';
  let cents = BigInt(match[2]) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= '5') cents += 1n;
  if (match[1]) cents = -cents;
  const result = Number(cents);
  if (!Number.isSafeInteger(result)) throw new RangeError('Money exceeds safe integer cents');
  return result;
}

export function fromCents(cents) {
  if (!Number.isSafeInteger(cents)) throw new RangeError('Expected safe integer cents');
  return cents / 100; // Legacy display/API units only; never use this for money arithmetic.
}

export function sumCents(values) {
  const total = values.reduce((sum, value) => sum + toCents(value), 0);
  if (!Number.isSafeInteger(total)) throw new RangeError('Money total exceeds safe integer cents');
  return total;
}
