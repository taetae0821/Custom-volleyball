import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', include: ['packages/shared/test/**/*.test.ts'], testTimeout: 30_000 } },
      { test: { name: 'server', include: ['apps/server/test/**/*.test.ts'], testTimeout: 20_000 } },
      { test: { name: 'client', include: ['apps/client/test/**/*.test.ts'] } },
      // Firebase 에뮬레이터가 필요하다: npm run test:firebase
      { test: { name: 'firebase', include: ['tests/firebase/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000, maxConcurrency: 6 } },
    ],
  },
});
