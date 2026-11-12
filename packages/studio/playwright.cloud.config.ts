import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import {
  CLOUD_E2E_ORIGIN,
  CLOUD_E2E_SKIP_REASON,
  readCloudE2eAccount,
} from './e2e/cloud/fixtures/cloud-e2e-environment';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const frontDoorRoot = path.resolve(packageRoot, '../front-door');
const signedIn = readCloudE2eAccount() !== null;

if (!signedIn && process.env.TEST_WORKER_INDEX === undefined) {
  console.warn(CLOUD_E2E_SKIP_REASON);
}

/**
 * Renku Cloud end to end: the real sandbox image under `wrangler dev` with
 * Docker, reached through the local front door as the person's browser and
 * an AI app reach it. The web server builds the workspace and the image
 * folder first, so the image runs the code under test; the first start also
 * builds the container image. PUBLIC_ORIGIN points signed links, the recorder
 * link and `studio current` at the local front door.
 */
export default defineConfig({
  testDir: './e2e/cloud/tests',
  testMatch: /.*\.cloud\.spec\.ts/,
  outputDir: path.join(packageRoot, 'tmp', 'cloud-e2e', 'playwright-results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['line']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: CLOUD_E2E_ORIGIN,
    viewport: { width: 1440, height: 1000 },
    // Sign-in types the test user's password, which a trace would keep.
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: signedIn
    ? {
        command: `pnpm --dir ../.. build && pnpm --dir ../.. --filter @gorenku/studio-sandbox image:context && pnpm exec wrangler dev --port 8787 --var PUBLIC_ORIGIN:${CLOUD_E2E_ORIGIN}`,
        cwd: frontDoorRoot,
        url: `${CLOUD_E2E_ORIGIN}/.well-known/oauth-protected-resource`,
        timeout: 45 * 60_000,
        reuseExistingServer: false,
        stdout: 'pipe',
        stderr: 'pipe',
      }
    : undefined,
});
