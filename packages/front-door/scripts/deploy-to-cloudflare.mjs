// Deploys Renku Cloud from this machine: builds the packages and the sandbox
// image folder, then `wrangler deploy` uploads the front door Worker, the
// RenkuSandbox Durable Object, the container image and the secrets, at the
// custom domain named by PUBLIC_ORIGIN in wrangler.jsonc. Docker must be running.
// Secrets come from packages/front-door/.production.vars (git-ignored, one
// NAME=value per line); their values are never printed.
// Usage: pnpm deploy:cloud [-- <extra wrangler deploy flags, e.g. --dry-run>]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(packageRoot, '..', '..');
const secretsFile = path.join(packageRoot, '.production.vars');
// OPERATOR_TOKEN turns on the operator routes, which publishing the sample film needs.
const REQUIRED_SECRETS = ['WORKOS_API_KEY', 'SESSION_SIGNING_KEY', 'INVITED_EMAILS', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'OPERATOR_TOKEN'];

const wranglerFlags = process.argv.slice(2).filter((flag) => flag !== '--');
assertSecretsFileComplete();
const customDomain = readCustomDomain();

run('pnpm', ['build']);
run('pnpm', ['--filter', '@gorenku/studio-sandbox', 'image:context']);
run('pnpm', ['--filter', '@gorenku/studio-front-door', 'exec', 'wrangler', 'deploy', '--secrets-file', secretsFile, '--domain', customDomain, ...wranglerFlags]);
// Every account's "Open sample project" copies from the sample library, so a fresh deploy publishes one.
run('node', ['packages/sandbox/scripts/publish-sample-library.mjs', '--front-door', `https://${customDomain}`, '--if-missing'], { OPERATOR_TOKEN: readSecret('OPERATOR_TOKEN') });

function assertSecretsFileComplete() {
  if (!existsSync(secretsFile)) {
    throw new Error(`FRONT_DOOR_DEPLOY_SECRETS_FILE_MISSING Create ${secretsFile} with ${REQUIRED_SECRETS.join(', ')}.`);
  }
  const present = new Set(readFileSync(secretsFile, 'utf8')
    .split('\n')
    .map((line) => /^([A-Z0-9_]+)=(.+)$/.exec(line.trim()))
    .filter(Boolean)
    .map((match) => match[1]));
  const missing = REQUIRED_SECRETS.filter((name) => !present.has(name));
  if (missing.length > 0) {
    throw new Error(`FRONT_DOOR_DEPLOY_SECRETS_MISSING ${secretsFile} has no value for ${missing.join(', ')}.`);
  }
}

function readCustomDomain() {
  const config = readFileSync(path.join(packageRoot, 'wrangler.jsonc'), 'utf8');
  const origin = /"PUBLIC_ORIGIN"\s*:\s*"https:\/\/([^"/]+)"/.exec(config);
  if (!origin) {
    throw new Error('FRONT_DOOR_DEPLOY_ORIGIN_MISSING wrangler.jsonc has no https PUBLIC_ORIGIN to deploy to.');
  }
  return origin[1];
}

function readSecret(name) {
  const line = readFileSync(secretsFile, 'utf8').split('\n').find((candidate) => candidate.startsWith(`${name}=`));
  return line.slice(name.length + 1).trim();
}

function run(command, args, environment = {}) {
  const result = spawnSync(command, args, { cwd: repositoryRoot, stdio: 'inherit', env: { ...process.env, ...environment } });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
