import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'], setupFiles: [new URL('./src/testing/workers-runtime-globals.ts', import.meta.url).pathname, new URL('./src/testing/fictional-providers.ts', import.meta.url).pathname] },
  resolve: {
    alias: [
      { find: 'cloudflare:workers', replacement: new URL('./src/testing/cloudflare-workers-stub.ts', import.meta.url).pathname },
      { find: '@gorenku/studio-diagnostics', replacement: new URL('../diagnostics/src/index.ts', import.meta.url).pathname },
    ],
  },
});
