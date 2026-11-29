import { defineConfig } from 'vitest/config';

// The eval launcher's own test: it starts the launcher as studio-skills'
// eval runner does, with the Worker in Wrangler's local runtime, so it runs
// on demand (`pnpm --filter @gorenku/studio-cloud test:eval-launcher`), not
// with the cloud package's fast tests.
export default defineConfig({
  test: { environment: 'node', include: ['tests/evals/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 180_000 },
});
