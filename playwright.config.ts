import { defineConfig } from '@playwright/test';

/** 먼저 npm run dev 로 전체 환경을 띄운 뒤 실행한다. 설치된 Chrome 을 사용한다. */
export default defineConfig({
  testDir: 'tests/e2e', timeout: 60_000, fullyParallel: true, workers: 3, reporter: 'list',
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', ignoreHTTPSErrors: process.env.E2E_BASE_URL !== undefined, channel: 'chrome', viewport: { width: 1280, height: 760 }, screenshot: 'only-on-failure', actionTimeout: 12_000, launchOptions: { args: ['--use-angle=metal', '--enable-gpu'] } },
});
