export function sydneyDate() {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-');
}

export function suggestedBuffer(amount) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(amount))) return '0.00';
  const [whole, fraction = ''] = String(amount).split('.');
  const cents = (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) / 10n;
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}
