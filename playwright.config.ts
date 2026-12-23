import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 40_000, retries: 0, reporter: 'list', fullyParallel: true, workers: process.env.CI ? 2 : 4,
  use: { baseURL: 'http://localhost:4399', timezoneId: 'America/Vancouver', reducedMotion: 'reduce', launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } },
  webServer: { command: 'node pipeline/serve.ts dist 4399', url: 'http://localhost:4399/', reuseExistingServer: false },
});
