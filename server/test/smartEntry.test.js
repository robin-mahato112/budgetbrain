import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { previewSentence } from '../services/smartEntryService.js';
import { confirmPendingDocument, deletePendingDocument, getPendingDocument, uploadAndExtract } from '../services/documentExtractionService.js';
import { assertAiConfigured, createGroqChatCompletion } from '../services/groqService.js';
import { recordAiTokens, reserveAiRequest } from '../services/usageService.js';

vi.mock('../services/groqService.js', () => ({ assertAiConfigured: vi.fn(), createGroqChatCompletion: vi.fn() }));
vi.mock('../services/usageService.js', () => ({ reserveAiRequest: vi.fn(), recordAiTokens: vi.fn().mockResolvedValue(undefined) }));

describe('reviewed entries', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.useRealTimers());

  it('keeps salary and spending as separate entries on their own Sydney dates', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-08T13:15:00Z'));
    const result = await previewSentence('owner', 'I got paid $1,247.38 from Wharf Bistro yesterday and paid $14.65 for Fish and Chips today', false);
    expect(result.extractedData.items).toMatchObject([
      { type: 'income', amount: 1247.38, occurredAt: '2026-12-08', description: 'Wharf Bistro' },
      { type: 'expense', amount: 14.65, occurredAt: '2026-12-09', description: 'Fish And Chips' },
    ]);
    expect(createGroqChatCompletion).not.toHaveBeenCalled();
    expect(() => getPendingDocument('another user', result.id)).toThrow();
  });

  it('lets an owner retry a failed save while rejecting simultaneous save and delete', async () => {
    const preview = await previewSentence('owner', 'Paid $82.16 for groceries', false);
    let rejectWrite;
    const writing = confirmPendingDocument('owner', preview.id, () => new Promise((_, reject) => { rejectWrite = reject; }));
    await expect(confirmPendingDocument('owner', preview.id, vi.fn())).rejects.toMatchObject({ statusCode: 409 });
    expect(() => deletePendingDocument('owner', preview.id)).toThrow();
    rejectWrite(new Error('write failed'));
    await expect(writing).rejects.toThrow('write failed');
    await confirmPendingDocument('owner', preview.id, async () => 'saved');
    expect(() => getPendingDocument('owner', preview.id)).toThrow();
  });

  it('expires unconfirmed previews after thirty minutes', async () => {
    vi.useFakeTimers();
    const preview = await previewSentence('owner', 'Earned $104.15 at Lakes Cafe', false);
    vi.advanceTimersByTime(30 * 60000);
    expect(() => getPendingDocument('owner', preview.id)).toThrow();
  });

  it('reads a grouped net pay amount and asks for manual entry on binary payslips', () => {
    const file = { userId: 'worker', fileName: 'salary-999.pdf', size: 260, kind: 'payslip' };
    expect(uploadAndExtract({ ...file, mimeType: 'text/plain', contentText: 'Harbour Cafe\nGross $1,630.81\nNet pay $1,247.38' }).extractedData.netPay).toBe(1247.38);
    expect(uploadAndExtract({ ...file, mimeType: 'application/pdf' })).toMatchObject({ extractionStatus: 'MANUAL_FALLBACK', extractedData: { netPay: 0, aiDetected: false } });
  });

  it('validates AI output and reserves a request for only the opted-in sentence', async () => {
    const item = { description: 'Ferry', category: 'Transport', type: 'expense', amount: 8.45, occurredAt: '2026-12-08' };
    const usage = { total_tokens: 27 };
    const complete = items => ({ choices: [{ message: { content: JSON.stringify({ items }) } }], usage });
    createGroqChatCompletion.mockResolvedValueOnce(complete([item])).mockResolvedValueOnce(complete([{ ...item, amount: 8.456 }]));
    const result = await previewSentence('commuter', 'Paid $8.45 for the ferry', true);
    expect(result).toMatchObject({ extractionStatus: 'AI_DETECTED', extractedData: { items: [item] } });
    expect(assertAiConfigured).toHaveBeenCalled();
    expect(reserveAiRequest).toHaveBeenCalledWith('commuter');
    expect(createGroqChatCompletion.mock.calls[0][0].messages[1]).toEqual({ role: 'user', content: 'Paid $8.45 for the ferry' });
    expect(recordAiTokens).toHaveBeenCalledWith('commuter', usage);
    await expect(previewSentence('commuter', 'Ferry', true)).rejects.toMatchObject({ code: 'ENTRY_AI_INVALID' });
    reserveAiRequest.mockRejectedValueOnce(new Error('quota'));
    await expect(previewSentence('commuter', 'Ferry', true)).rejects.toThrow('quota');
    expect(createGroqChatCompletion).toHaveBeenCalledTimes(2);
  });
});
