// The Worker of packages/cloud in Wrangler's local runtime for one eval, as
// the local end-to-end check runs it: its Durable Objects, R2 and static
// assets in the eval's state folder, fictional secrets, and sign-in through
// the operator routes, with a stand-in WorkOS API for the membership check. Nothing reaches
// WorkOS or Cloudflare.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { experimental_readRawConfig, unstable_dev } from 'wrangler';
import { startFakeWorkosApi } from '../fake-workos-api.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FICTIONAL_PROVIDER_ENGINES = fileURLToPath(new URL('./fictional-provider-engines.ts', import.meta.url));
/** The cloud's own bundle inputs, generated from the built workspace packages and the Skills under test. */
const BUNDLE_INPUT_SCRIPTS = ['generate-project-database.mjs', 'generate-product-files.mjs', 'assemble-static-assets.mjs'];
/** An agent token is issued again once it has less than this left, so a long eval never sends an expired one. */
const AGENT_TOKEN_MARGIN_MS = 10 * 60_000;
/** The stand-in WorkOS organization whose one member is the eval's person. */
const EVAL_ORGANIZATION_ID = 'org_cloud_eval';

/**
 * Starts the Worker for `person` (`{ workosUserId, email }`, the one invited
 * person) with the Skills of the studio-skills checkout `skillsRoot`, and
 * answers `{ origin, agentToken(), stop() }`. `agentToken()` answers an agent
 * token for the person's account from the operator route, `{ token, expiresAt }`
 * with at least ten minutes left.
 */
export async function startEvalWorker({ stateFolder, skillsRoot, person }) {
  generateBundleInputs(skillsRoot);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const operatorToken = randomBytes(24).toString('hex');
  const workosApiKey = randomBytes(16).toString('hex');
  const workos = await startFakeWorkosApi({ apiKey: workosApiKey, organizationId: EVAL_ORGANIZATION_ID, members: [person.workosUserId], keepProcessAlive: false });
  // Wrangler keeps its build and cache files in the working folder's .wrangler/; they go with the eval's state.
  process.chdir(stateFolder);
  const worker = await unstable_dev(path.join(PACKAGE_ROOT, 'src', 'index.ts'), {
    config: writeEvalWorkerConfig(stateFolder),
    local: true,
    ip: '127.0.0.1',
    port,
    persistTo: path.join(stateFolder, 'worker-state'),
    envFiles: [writeEnvFile(stateFolder, { origin, operatorToken, workos: { origin: workos.origin, apiKey: workosApiKey } })],
    logLevel: 'warn',
    experimental: { disableExperimentalWarning: true },
  });
  const agentTokens = createAgentTokens({ origin, operatorToken, person });
  await agentTokens.current();
  return {
    origin,
    agentToken: () => agentTokens.current(),
    stop: async () => {
      await worker.stop();
      await workos.close();
    },
  };
}

/** The bundle inputs a Worker build reads, with the Skills of `skillsRoot`; their output goes to stderr. */
function generateBundleInputs(skillsRoot) {
  for (const script of BUNDLE_INPUT_SCRIPTS) {
    execFileSync(process.execPath, [path.join(PACKAGE_ROOT, 'scripts', script)], {
      cwd: PACKAGE_ROOT,
      env: { ...process.env, RENKU_SKILLS_REPOSITORY: skillsRoot },
      stdio: ['ignore', 2, 2],
    });
  }
}

/**
 * The Worker's own configuration with one change: Engines' fictional
 * providers in place of Renku's (fictional-provider-engines.ts). Paths are
 * made absolute, as the file is written in the state folder.
 */
function writeEvalWorkerConfig(stateFolder) {
  const { rawConfig } = experimental_readRawConfig({ config: path.join(PACKAGE_ROOT, 'wrangler.jsonc') });
  const { $schema: _schema, ...workerConfig } = rawConfig;
  const alias = Object.fromEntries(Object.entries(rawConfig.alias ?? {}).map(([name, target]) => [name, path.resolve(PACKAGE_ROOT, target)]));
  const file = path.join(stateFolder, 'eval.wrangler.json');
  fs.writeFileSync(file, JSON.stringify({
    ...workerConfig,
    main: path.resolve(PACKAGE_ROOT, rawConfig.main),
    alias: { ...alias, '@gorenku/studio-engines': FICTIONAL_PROVIDER_ENGINES },
    assets: { ...rawConfig.assets, directory: path.resolve(PACKAGE_ROOT, rawConfig.assets.directory) },
  }));
  return file;
}

/** Fictional secrets instead of .dev.vars; the Worker's address is its public origin, so the links it signs reach it. */
function writeEnvFile(stateFolder, { origin, operatorToken, workos }) {
  const file = path.join(stateFolder, 'eval-worker.env');
  fs.writeFileSync(file, [
    `PUBLIC_ORIGIN=${origin}`,
    `SESSION_SIGNING_KEY=${randomBytes(32).toString('hex')}`,
    `OPERATOR_TOKEN=${operatorToken}`,
    `WORKOS_API_ORIGIN=${workos.origin}`,
    `WORKOS_ORGANIZATION_ID=${EVAL_ORGANIZATION_ID}`,
    `WORKOS_API_KEY=${workos.apiKey}`,
    'R2_ACCESS_KEY_ID=cloud-eval-unused',
    'R2_SECRET_ACCESS_KEY=cloud-eval-unused',
    '',
  ].join('\n'), { mode: 0o600 });
  return file;
}

function createAgentTokens({ origin, operatorToken, person }) {
  let issued = null;
  return {
    async current() {
      if (!issued || issued.expiresAt - Date.now() < AGENT_TOKEN_MARGIN_MS) {
        issued = await issueAgentToken(origin, operatorToken, person);
      }
      return issued;
    },
  };
}

async function issueAgentToken(origin, operatorToken, person) {
  const response = await fetch(`${origin}/operator/agent-tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` },
    body: JSON.stringify(person),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok || typeof answer?.token !== 'string') {
    throw new StructuredError({ code: 'CLOUD_EVAL_AGENT_TOKEN_REFUSED', message: `The operator route refused an agent token (${response.status}): ${JSON.stringify(answer)}` });
  }
  return { token: answer.token, expiresAt: Date.parse(answer.expiresAt) };
}

/** A free port on this computer for the Worker, so the links it signs name its own address. */
async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
