/* Playwright config: serves app/ via tests/server.mjs, single worker. */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 45000,   // first test pays browser/server cold start (~18s observed)
  workers: 1,
  reporter: [['list']],
  webServer: {
    command: 'node server.mjs',
    url: 'http://127.0.0.1:8931',
    reuseExistingServer: true,
    timeout: 10000,
  },
});
