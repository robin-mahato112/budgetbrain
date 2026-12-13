import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { env } from '../config/env.js';
import { extractFields, parseQuickAddText, uploadAndExtract } from '../services/documentExtractionService.js';
import { localDate } from '../services/calendar.js';
import { confirmExtractedDocument, deleteDocumentPreview, listDocumentPreviews } from '../controllers/documentController.js';

const db = vi.hoisted(() => ({
  $transaction: (fn) => fn(db),
  $queryRaw: vi.fn(),
  documentPreview: { findFirst: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  transaction: { findFirst: vi.fn(), create: vi.fn(), createMany: vi.fn() },
  schedule: { create: vi.fn() },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));

const today = localDate();
const req = { user: { id: 'alice' }, params: { id: 'preview-id' } };
const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), end: vi.fn() };
const text = (value) => uploadAndExtract({ mimeType: 'text/plain', fileName: 'IMG_1234.txt', data: Buffer.from(value) });
const quick = (value) => parseQuickAddText(value, today);

describe('document data', () => {
  it('ignores dates, invoice numbers, subtotals and filenames when extracting totals', async () => {
    const receipt = await text('Woolworths\n27/06/2026\nSubtotal $1,200.00\nGST $31.25\nTotal $1,231.25');
    expect(receipt.extractedData).toMatchObject({ amount: 1231.25, merchant: 'Woolworths', occurredAt: '2026-06-27' });
    expect((await text('Cafe\n2026-06-27\nOrder 900')).extractedData.amount).toBeNull();
    expect((await text('Cafe\n$100\n$50')).extractedData.amount).toBeNull();
    expect((await text('Cafe\n2026-02-31\nTotal $39')).extractedData.occurredAt).toEqual('');
  });

  it('distinguishes net pay from gross and invoice dates from due dates', () => {
    expect(extractFields('payslip', 'Employer: Sample\nGross pay $520\nPAYG $20\nNet pay $500')).toMatchObject({
      employer: 'Sample', grossPay: 520, taxWithheld: 20, netPay: 500,
    });
    expect(extractFields('payslip', 'Gross pay $520').netPay).toBeNull();
    expect(extractFields('invoice', 'Issue date 12/02/2026\nTotal $25').dueDate).toBe('');
    expect(extractFields('invoice', 'Provider: Sample\nInvoice 12/02/2026\nDue 24/02/2026\nAmount due $140\nUnpaid monthly')).toMatchObject({
      provider: 'Sample', dueDate: '2026-02-24', paymentStatus: 'due', frequency: 'monthly', amountDue: 140,
    });
  });

  it('handles expenses, income, mixed sentences and dollars with thousands separators', () => {
    const items = parseQuickAddText('I got paid $1,250.25 from work and paid $25 for lunch yesterday.', '2026-03-01').extractedData.items;
    expect(items).toMatchObject([
      { description: 'Work', amount: 1250.25, type: 'income', category: 'Income', occurredAt: '2026-03-01' },
      { description: 'Lunch', amount: 25, type: 'expense', category: 'Dining', occurredAt: '2026-02-28' },
    ]);
    expect(quick('Paid $85 for a deposit').extractedData.items[0].type).toBe('expense');
    expect(quick('Lunch $25,$40 for fuel').extractedData.items).toHaveLength(2);
    expect(() => quick('Lunch $25 fuel $40')).toThrow(/one payment/);
    expect(() => quick('lunch')).toThrow(/amount/);
    expect(() => quick('')).toThrow(/sentence/);
  });

  it('enforces active flags, allowed types, size limits and file signatures', async () => {
    const prior = { ...env };
    try {
      env.UPLOADS_ENABLED = false;
      await expect(text('Sample')).rejects.toMatchObject({ statusCode: 503 });
      env.UPLOADS_ENABLED = true;
      env.ALLOWED_UPLOAD_TYPES = 'txt,png';
      await expect(uploadAndExtract({ mimeType: 'application/pdf', data: Buffer.from('%PDF-') })).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
      await expect(uploadAndExtract({ mimeType: 'image/png', data: Buffer.from('plain') })).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
      env.MAX_UPLOAD_SIZE_MB = 1;
      await expect(uploadAndExtract({ mimeType: 'image/png', data: Buffer.alloc(1024 * 1024 + 1) })).rejects.toMatchObject({ statusCode: 413 });
      await expect(uploadAndExtract({ mimeType: 'text/csv', data: Buffer.from('date,amount') })).rejects.toThrow(/Transactions/);
    } finally { Object.assign(env, prior); }
  });
});

describe('confirmation', () => {
  it('preserves quick income and uses edited text as the displayed merchant', async () => {
    const preview = quick('I got paid $500 from Cafe');
    preview.extractedData.items[0].description = 'Corner Cafe';
    db.documentPreview.findFirst.mockResolvedValueOnce(preview);
    db.documentPreview.deleteMany.mockResolvedValueOnce({ count: 1 });
    await confirmExtractedDocument(req, res);
    expect(db.transaction.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: 'alice', merchant: 'Corner Cafe', type: 'INCOME', amount: 500, source: 'quick_add', category: 'Income',
    }) });
  });

  it('scopes list, read and discard to unexpired previews belonging to this user', async () => {
    db.documentPreview.findMany.mockResolvedValueOnce([]);
    db.documentPreview.findFirst.mockResolvedValueOnce(null);
    db.documentPreview.deleteMany.mockResolvedValueOnce({ count: 0 });
    await listDocumentPreviews(req, res);
    await expect(confirmExtractedDocument(req, res)).rejects.toMatchObject({ statusCode: 404 });
    await expect(deleteDocumentPreview(req, res)).rejects.toMatchObject({ statusCode: 404 });
    for (const fn of [db.documentPreview.findFirst, db.documentPreview.deleteMany, db.documentPreview.findMany]) {
      expect(fn.mock.calls[0][0].where).toMatchObject({ userId: 'alice', expiresAt: { gt: expect.any(Date) } });
    }
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it('rejects missing direction, invalid dates, excessive precision and repeat submissions', async () => {
    const preview = quick('I got paid $500 from Cafe');
    for (const bad of [{ type: '' }, { occurredAt: '2026-02-30' }, { amount: '20.123' }, { amount: 0 }]) {
      db.documentPreview.findFirst.mockResolvedValueOnce(preview);
      const editedData = { items: [{ ...preview.extractedData.items[0], ...bad }] };
      await expect(confirmExtractedDocument({ ...req, body: { editedData } }, res)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(db.documentPreview.deleteMany).not.toHaveBeenCalled();
    db.documentPreview.findFirst.mockResolvedValueOnce(preview);
    db.documentPreview.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(confirmExtractedDocument(req, res)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it('schedules unpaid invoices without posting an expense', async () => {
    db.documentPreview.findFirst.mockResolvedValueOnce({
      kind: 'invoice', extractedData: extractFields('invoice', 'Provider: Telecom\nDue ' + today + '\nMonthly\nTotal $52'),
    });
    db.documentPreview.deleteMany.mockResolvedValueOnce({ count: 1 });
    await confirmExtractedDocument(req, res);
    expect(db.schedule.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: 'alice', type: 'expense', name: 'Telecom', amount: 52, frequency: 'monthly', essential: true,
    }) });
    expect(db.transaction.create).not.toHaveBeenCalled();
  });
});

// Build a small, synthetic one-page document using only standard PDF objects.
// Keep native OCR tests reproducible without storing photos or test credentials.
function pdf(jpeg) {
  const stream = jpeg ? 'q 480 0 0 180 0 0 cm /Scan Do Q' :
    'BT /F1 24 Tf 28 120 Td (Example Cafe) Tj 0 -44 Td (Total $82.40) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 180] /Resources << /Font << /F1 5 0 R >>' +
      (jpeg ? ' /XObject << /Scan 6 0 R >>' : '') + ' >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  if (jpeg) objects.push('<< /Type /XObject /Subtype /Image /Filter /DCTDecode /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width 960 /Height 360 /Length ' +
    jpeg.length + ' >>\nstream\n' + jpeg.toString('latin1') + '\nendstream');
  let data = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((obj, i) => {
    offsets.push(String(data.length).padStart(10, '0'));
    data += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  });
  const start = data.length;
  data += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets) data += offset + ' 00000 n \n';
  data += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  return Buffer.from(data, 'latin1');
}

it.runIf(process.env.RUN_OCR_TESTS === 'true')('reads local PDF text, PNG, JPEG and scanned PDF bytes without network access', async () => {
  const original = pdf();
  const render = (type) => execFileSync('pdftoppm', ['-singlefile', '-scale-to', '960', '-' + type, '-'], { input: original });
  const jpeg = render('jpeg');
  for (const [data, mimeType, extractionStatus] of [
    [original, 'application/pdf', 'TEXT_EXTRACTED'], [render('png'), 'image/png', 'OCR_EXTRACTED'],
    [jpeg, 'image/jpeg', 'OCR_EXTRACTED'], [pdf(jpeg), 'application/pdf', 'OCR_EXTRACTED'],
  ]) {
    const result = await uploadAndExtract({ data, mimeType, kind: 'receipt', fileName: 'IMG_1234' });
    expect(result).toMatchObject({ extractionStatus, extractedData: { amount: 82.4 } });
  }
}, 30000);
