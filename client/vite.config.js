import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const src = normalizePath(fileURLToPath(new URL('./src', import.meta.url))) + '/';
// The device build resolves the service transport at compile time. Requests
// cannot fall back to the remote API when storage is unavailable.
const deviceTransport = {
  name: 'budgetbrain-device-transport',
  enforce: 'pre',
  resolveId(id, importer) {
    if (importer && normalizePath(importer).startsWith(src) && (id === './api' || id.endsWith('/services/api'))) return src + 'local/api.js';
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'browser' && deviceTransport],
  define: { 'import.meta.env.VITE_BROWSER_APP': JSON.stringify(String(mode === 'browser')) },
  test: {
    include: ['src/test/**/*.test.{js,jsx}'],
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    globals: true,
    css: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
}));
