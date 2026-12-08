import { FinancialSourceProvider } from './FinancialSourceProvider.js';
import { normalizeTransaction } from '../transactionNormalizationService.js';
import { AppError } from '../../lib/errors.js';
import { parseCsvDate, parseCsvMoney } from '../csvValues.js';

export class CsvProvider extends FinancialSourceProvider {
  constructor() { super('CSV'); }
  normalize(row, mapping, options = {}) {
    const date = parseCsvDate(row[mapping.date]);
    if (!date) throw new AppError(400, 'CSV_INVALID_DATE', 'Choose a valid calendar date in DD/MM/YYYY or YYYY-MM-DD format.');
    const amount = amountFor(row, mapping);
    return normalizeTransaction({
      source: 'CSV',
      transactionDate: date,
      description: row[mapping.description],
      merchant: mapping.merchant ? row[mapping.merchant] : row[mapping.description],
      amount,
      direction: mapping.type ? row[mapping.type] : amount < 0 ? 'EXPENSE' : 'INCOME',
      category: mapping.category ? row[mapping.category] : undefined,
      currency: mapping.currency ? row[mapping.currency] : options.defaultCurrency,
      accountName: mapping.accountName ? row[mapping.accountName] : options.accountName,
    }, options);
  }
}

function amountFor(row, mapping) {
  if (mapping.amount) return parseCsvMoney(row[mapping.amount]);
  const debit = mapping.debit ? parseCsvMoney(row[mapping.debit]) : 0;
  const credit = mapping.credit ? parseCsvMoney(row[mapping.credit]) : 0;
  if (debit && credit) throw new AppError(400, 'CSV_AMBIGUOUS_AMOUNT', 'A row can have a debit or a credit, not both.');
  return credit ? Math.abs(credit) : -Math.abs(debit);
}
