import { describe, expect, it } from 'vitest';
import { inspectCsv } from '../services/csvImportService.js';

const csv = (date, amount) => inspectCsv('Date,Description,Amount\n' + date + ',Bistro lunch,"' + amount + '"');

describe('statement validation before import', () => {
  it.each(['31/02/2026', '2026-02-29', '31-04-2026', '2026-13-01', '12/00/2026', '1'])
    ('flags impossible or ambiguous date %s', date => expect(csv(date, '-19.87').invalid).toHaveLength(1));
  it.each(['-1,23.12', '1 2', '-1E3', '2.005', '3,45,678', '99999999999.00', '(+45)'])
    ('flags unsupported amount %s', amount => expect(csv('2026-03-01', amount).invalid).toHaveLength(1));
  it.each([['($1,234.01)', 1234.01, 'EXPENSE'], ['+1,234.00', 1234, 'INCOME'], ['-0.01', 0.01, 'EXPENSE']])
    ('retains exact cents and direction for %s', (text, amount, direction) => {
      expect(csv('29/2/2028', text).normalized[0].transaction).toMatchObject({ amount, direction, transactionDate: new Date('2028-02-29T00:00:00Z') });
    });
  it('flags extra fields and conflicting debit and credit on the same row', () => {
    expect(inspectCsv('Date,Description,Amount\n2026-01-02,Rent,1,200').invalid).toHaveLength(1);
    expect(inspectCsv('Date,Description,Debit,Credit\n2026-01-02,Rent,800,20').invalid).toHaveLength(1);
  });
});
