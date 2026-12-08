import { defineConfig, devices } from '@playwright/test';

// Never reuse an existing development service or infer its database URL.
if (!process.env.E2E_DATABASE_URL) throw new Error('Set E2E_DATABASE_URL to a disposable, migrated PostgreSQL database.');
const env = {
  NODE_ENV: 'test', PORT: '5001', DATABASE_URL: process.env.E2E_DATABASE_URL,
  JWT_SECRET: 'e2e-only-not-a-production-secret-123456789',
  CLIENT_URL: 'http://127.0.0.1:4173', LOG_LEVEL: 'silent',
  AI_FEATURES_ENABLED: 'false', GEMINI_OCR_ENABLED: 'false',
  HOLIDAY_API_URL: 'http://127.0.0.1:9',
};
export default defineConfig({
  testDir: './e2e', timeout: 120000, expect: { timeout: 15000 },
  workers: 1, fullyParallel: false, forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:4173', actionTimeout: 15000, trace: 'retain-on-failure', screenshot: 'only-on-failure', video: process.env.RECORD_DEMO ? 'on' : 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
  ],
  webServer: [
    { command: 'node ../server/index.js', url: 'http://127.0.0.1:5001/health', env, reuseExistingServer: false, timeout: 60000 },
    { command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173',
      env: { API_PROXY_TARGET: 'http://127.0.0.1:5001', VITE_API_URL: 'http://127.0.0.1:5001' }, reuseExistingServer: false },
  ],
});
