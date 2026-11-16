// Deploys Renku Cloud from this machine: builds what the Worker bundle imports (Core, the Studio
// server and web app, the CLI's provider composition) and generates the bundled Project database
// and the files that ship with Renku (the catalog and the committed studio-skills files, so the
// studio-skills repository must be beside this one or named by RENKU_SKILLS_REPOSITORY), then
// `wrangler deploy` uploads the front door Worker, its AccountObject and ProjectObject
// Durable Objects, Studio's web app as static assets, and the secrets, at the custom domain named
// by PUBLIC_ORIGIN in wrangler.jsonc.
// Secrets come from packages/cloud/.production.vars (git-ignored, one NAME=value per line);
// their values are never printed. OPERATOR_TOKEN is optional: without it the operator routes do
// not exist.
// Usage: pnpm deploy:cloud [-- <extra wrangler deploy flags, e.g. --dry-run>]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(packageRoot, '..', '..');
const secretsFile = path.join(packageRoot, '.production.vars');
const REQUIRED_SECRETS = ['WORKOS_API_KEY', 'SESSION_SIGNING_KEY', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];

const wranglerFlags = process.argv.slice(2).filter((flag) => flag !== '--');
assertSecretsFileComplete();
const customDomain = readCustomDomain();
assertOrganizationNamed();

run('pnpm', ['--filter', '@gorenku/studio-cloud', 'run', 'build:bundle-inputs']);
run('pnpm', ['--filter', '@gorenku/studio-cloud', 'exec', 'wrangler', 'deploy', '--secrets-file', secretsFile, '--domain', customDomain, ...wranglerFlags]);

function assertSecretsFileComplete() {
  if (!existsSync(secretsFile)) {
    throw new Error(`CLOUD_DEPLOY_SECRETS_FILE_MISSING Create ${secretsFile} with ${REQUIRED_SECRETS.join(', ')}.`);
  }
  const present = new Set(readFileSync(secretsFile, 'utf8')
    .split('\n')
    .map((line) => /^([A-Z0-9_]+)=(.+)$/.exec(line.trim()))
    .filter(Boolean)
    .map((match) => match[1]));
  const missing = REQUIRED_SECRETS.filter((name) => !present.has(name));
  if (missing.length > 0) {
    throw new Error(`CLOUD_DEPLOY_SECRETS_MISSING ${secretsFile} has no value for ${missing.join(', ')}.`);
  }
}

function assertOrganizationNamed() {
  const config = readFileSync(path.join(packageRoot, 'wrangler.jsonc'), 'utf8');
  if (!/"WORKOS_ORGANIZATION_ID"\s*:\s*"org_[A-Za-z0-9]+"/.test(config)) {
    throw new Error('CLOUD_DEPLOY_ORGANIZATION_MISSING wrangler.jsonc has no WORKOS_ORGANIZATION_ID (org_…): without it no one can sign in.');
  }
}

function readCustomDomain() {
  const config = readFileSync(path.join(packageRoot, 'wrangler.jsonc'), 'utf8');
  const origin = /"PUBLIC_ORIGIN"\s*:\s*"https:\/\/([^"/]+)"/.exec(config);
  if (!origin) {
    throw new Error('CLOUD_DEPLOY_ORIGIN_MISSING wrangler.jsonc has no https PUBLIC_ORIGIN to deploy to.');
  }
  return origin[1];
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repositoryRoot, stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
