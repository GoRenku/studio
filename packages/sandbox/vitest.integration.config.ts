import { defineConfig } from 'vitest/config';

// The cloud scenario suite (Q1). Scenarios run the built packages, as the
// sandbox image does, so run `pnpm build` first. The sandbox package does not
// depend on Engines, so only the fictional test provider is mapped to Engines'
// build by path. Each file runs in its own process because a cloud agent
// switches the process environment to its person's Renku home.
export default defineConfig({
  test: {
    environment: 'node',
    env: { RENKU_TELEMETRY_DISABLED: '1' },
    include: ['tests/scenarios/**/*.test.ts'],
    pool: 'forks',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    globalSetup: [new URL('../../scripts/vitest-renku-tmpdir-cleanup.mjs', import.meta.url).pathname],
  },
  resolve: {
    alias: [
      { find: '@gorenku/studio-engines/testing', replacement: new URL('../engines/dist/testing/fictional-provider.js', import.meta.url).pathname },
    ],
  },
});
