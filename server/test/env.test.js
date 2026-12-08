import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
it('actually disables optional AI and uploads when environment values say false', async () => {
  vi.stubEnv('AI_FEATURES_ENABLED', 'false');
  vi.stubEnv('GEMINI_OCR_ENABLED', 'false');
  vi.stubEnv('UPLOADS_ENABLED', 'false');
  vi.resetModules();
  const { env } = await import('../config/env.js');
  expect(env.AI_FEATURES_ENABLED).toBe(false);
  expect(env.GEMINI_OCR_ENABLED).toBe(false);
  expect(env.UPLOADS_ENABLED).toBe(false);
});
