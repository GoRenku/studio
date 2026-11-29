import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import {
  CLOUD_E2E_ORIGIN,
  CLOUD_E2E_PERSON,
  CLOUD_E2E_PORT,
  cloudE2eStateFolder,
  readMissingCloudE2eRequirement,
} from './e2e/cloud/fixtures/cloud-e2e-environment';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const cloudRoot = path.resolve(packageRoot, '../cloud');
const missingRequirement = readMissingCloudE2eRequirement();
const isRunner = process.env.TEST_WORKER_INDEX === undefined;
// One operator token per run; the workers this process starts inherit it.
process.env.RENKU_CLOUD_E2E_OPERATOR_TOKEN ??= randomBytes(24).toString('hex');
process.env.RENKU_CLOUD_E2E_WORKOS_API_KEY ??= randomBytes(16).toString('hex');
// A stand-in WorkOS API beside the Worker, where the suite's person is a member of the Renku Cloud organization.
const workosPort = CLOUD_E2E_PORT + 1;
const workosOrganizationId = 'org_cloud_e2e';

const stateFolder = cloudE2eStateFolder();
const envFile = path.join(stateFolder, 'cloud-e2e.env');
if (isRunner && missingRequirement === null) {
  // Each run starts with empty local Durable Objects and R2, and fictional secrets instead of .dev.vars.
  fs.rmSync(stateFolder, { recursive: true, force: true });
  fs.mkdirSync(stateFolder, { recursive: true });
  fs.writeFileSync(envFile, [
    `PUBLIC_ORIGIN=${CLOUD_E2E_ORIGIN}`,
    `SESSION_SIGNING_KEY=${randomBytes(32).toString('hex')}`,
    `OPERATOR_TOKEN=${process.env.RENKU_CLOUD_E2E_OPERATOR_TOKEN}`,
    `WORKOS_API_ORIGIN=http://127.0.0.1:${workosPort}`,
    `WORKOS_ORGANIZATION_ID=${workosOrganizationId}`,
    `WORKOS_API_KEY=${process.env.RENKU_CLOUD_E2E_WORKOS_API_KEY}`,
    'R2_ACCESS_KEY_ID=cloud-e2e-unused',
    'R2_SECRET_ACCESS_KEY=cloud-e2e-unused',
    '',
  ].join('\n'), { mode: 0o600 });
}
if (isRunner && missingRequirement !== null) {
  console.warn(missingRequirement);
}

/**
 * Renku Cloud end to end: the Worker of packages/cloud with its Durable
 * Objects, R2 and static assets in Wrangler's local runtime, reached as the
 * person's browser and an AI app reach it. The browser and the AI app sign
 * in with the Worker's development sign-in, as the local end-to-end check
 * does; nothing reaches WorkOS or Cloudflare. The web server builds the
 * Worker's bundle inputs first, so it runs the code under test.
 */
export default defineConfig({
  testDir: './e2e/cloud/tests',
  testMatch: /.*\.cloud\.spec\.ts/,
  outputDir: path.join(packageRoot, 'tmp', 'cloud-e2e', 'playwright-results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 5 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['line']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: CLOUD_E2E_ORIGIN,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: missingRequirement === null
    ? [{
        command: `node tests/fake-workos-api.mjs --port ${workosPort} --api-key ${process.env.RENKU_CLOUD_E2E_WORKOS_API_KEY} --organization-id ${workosOrganizationId} --member ${CLOUD_E2E_PERSON.workosUserId}`,
        cwd: cloudRoot,
        port: workosPort,
        reuseExistingServer: false,
        stdout: 'pipe',
        stderr: 'pipe',
      }, {
        command: `pnpm run build:bundle-inputs && pnpm exec wrangler dev --local --ip 127.0.0.1 --port ${CLOUD_E2E_PORT} --persist-to ${path.join(stateFolder, 'state')} --env-file ${envFile} --show-interactive-dev-session=false`,
        cwd: cloudRoot,
        url: `${CLOUD_E2E_ORIGIN}/.well-known/oauth-protected-resource`,
        timeout: 20 * 60_000,
        reuseExistingServer: false,
        stdout: 'pipe',
        stderr: 'pipe',
        env: { WRANGLER_SEND_METRICS: 'false' },
      }]
    : undefined,
});
