import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('disables uploads, AI and OCR when deployment values are the string false', async () => {
  for (const key of ['AI_FEATURES_ENABLED', 'OCR_ENABLED', 'UPLOADS_ENABLED']) vi.stubEnv(key, 'false');
  const { env } = await import('../config/env.js');
  expect(env).toMatchObject({ AI_FEATURES_ENABLED: false, OCR_ENABLED: false, UPLOADS_ENABLED: false });
});

it('supports the legacy OCR switch and rejects unrecognised values', async () => {
  vi.stubEnv('OCR_ENABLED', undefined);
  vi.stubEnv('GEMINI_OCR_ENABLED', 'false');
  expect((await import('../config/env.js')).env.OCR_ENABLED).toBe(false);
  vi.resetModules();
  vi.stubEnv('UPLOADS_ENABLED', 'maybe');
  await expect(import('../config/env.js')).rejects.toThrow(/UPLOADS_ENABLED/);
});
