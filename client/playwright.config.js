import { defineConfig } from '@playwright/test';

if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) {
  throw new Error('Set NODE_ENV=test and DATABASE_URL to a disposable, migrated and seeded PostgreSQL database.');
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    timezoneId: 'Australia/Sydney',
    viewport: { width: 1360, height: 880 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: [
    {
      command: 'npm run preview -- --outDir dist-preview --host 127.0.0.1 --port 5181 --strictPort',
      url: 'http://127.0.0.1:5181', reuseExistingServer: false,
    },
    {
      command: 'npm --prefix ../server start', url: 'http://127.0.0.1:5000/health', reuseExistingServer: false,
      env: {
        PORT: '5000', CLIENT_URL: 'http://127.0.0.1:5173', GROQ_API_KEY: '', SENTRY_DSN: '',
        BASIQ_API_KEY: '', RESEND_API_KEY: '', MAIL_FROM: '',
      },
    },
    { command: 'npm run preview -- --host 127.0.0.1 --port 5173 --strictPort', url: 'http://127.0.0.1:5173', reuseExistingServer: false },
  ],
});
