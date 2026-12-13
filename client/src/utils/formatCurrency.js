let currency = 'AUD';
export function setCurrency(value) {
  currency = ['AUD', 'NZD', 'USD'].includes(value) ? value : 'AUD';
}

export function formatCurrency(value, options = {}) {
  const numericValue = Number(value);
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency,
    maximumFractionDigits: options.decimals ?? 2,
    minimumFractionDigits: options.decimals ?? 0,
  }).format(Number.isFinite(numericValue) ? numericValue : 0);
}
