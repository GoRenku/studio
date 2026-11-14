import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Tests never send usage statistics, even on a machine that opted in.
    env: { RENKU_TELEMETRY_DISABLED: '1' },
    include: ['src/**/*.test.ts'],
    globalSetup: [
      new URL('../../scripts/vitest-renku-tmpdir-cleanup.mjs', import.meta.url)
        .pathname,
    ],
    exclude: ['node_modules/**', 'dist/**'],
  },
  resolve: {
    alias: [
      {
        find: '@gorenku/studio-core/server/project-selection',
        replacement: new URL('../core/src/server/project-selection/index.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio-core/server/cloud-saves',
        replacement: new URL('../core/src/server/cloud-saves/index.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio-core/server/cloud-account',
        replacement: new URL('../core/src/server/cloud-account/index.ts', import.meta.url).pathname,
      },
      {
        find: /^@gorenku\/studio-core\/server$/,
        replacement: new URL('../core/src/server/index.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio-core/client',
        replacement: new URL('../core/src/client/index.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio-engines/testing',
        replacement: new URL('../engines/src/testing/fictional-provider.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio-engines',
        replacement: new URL('../engines/src/index.ts', import.meta.url).pathname,
      },
      {
        find: '@gorenku/studio/server',
        replacement: new URL('../studio/server/index.ts', import.meta.url).pathname,
      },
    ],
  },
});
