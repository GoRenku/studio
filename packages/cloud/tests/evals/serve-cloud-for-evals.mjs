// Serves Renku Cloud for agent evals (Q3) on loopback until stopped, for
// studio-skills' `pnpm eval:cloud`. Test-only: nothing in src/ imports it.
//
//   node tests/evals/serve-cloud-for-evals.mjs \
//     --fixture small-film --workspace <dir> --skills-root <studio-skills> \
//     [--agent-files <set>]... [--provider-job-ms <ms>]
//
// When everything is listening it prints one JSON line with the addresses
// (see startCloudForEvals) and keeps serving; SIGTERM or SIGINT stops it and
// removes its state folder. Run `pnpm build` first: the Worker bundles the
// built packages, and the fixture is made with the built CLI. Everything
// else the launcher and Wrangler print goes to stderr, so stdout holds only
// the addresses line.
import path from 'node:path';
import { parseArgs } from 'node:util';

const writeStdout = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr);

const { values } = parseArgs({
  options: {
    fixture: { type: 'string' },
    workspace: { type: 'string' },
    'skills-root': { type: 'string' },
    'agent-files': { type: 'string', multiple: true, default: [] },
    'provider-job-ms': { type: 'string', default: '5000' },
  },
});
const missing = ['fixture', 'workspace', 'skills-root'].filter((name) => !values[name]);
const providerJobMs = Number(values['provider-job-ms']);
if (missing.length > 0) {
  fail('CLOUD_EVAL_LAUNCHER_ARGUMENTS_INVALID', `missing --${missing.join(', --')}.`);
}
if (!Number.isInteger(providerJobMs) || providerJobMs < 0) {
  fail('CLOUD_EVAL_LAUNCHER_ARGUMENTS_INVALID', '--provider-job-ms must be a whole number of milliseconds.');
}

const { startCloudForEvals } = await import('./cloud-for-evals.mjs');
let cloud;
try {
  cloud = await startCloudForEvals({
    fixture: values.fixture,
    workspace: path.resolve(values.workspace),
    skillsRoot: path.resolve(values['skills-root']),
    agentFiles: values['agent-files'],
    providerJobMs,
  });
} catch (error) {
  fail(error?.code ?? 'CLOUD_EVAL_LAUNCHER_START_FAILED', error instanceof Error ? error.stack : String(error));
}
const { close, ...addresses } = cloud;
writeStdout(`${JSON.stringify(addresses)}\n`);

// Miniflare's exit hook ends the process on SIGTERM and SIGINT before
// anything is cleaned up. This process is the launcher's, so it stops the
// Worker itself (which removes that hook), then the rest, then exits.
let closing = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.removeAllListeners(signal);
  process.on(signal, () => {
    if (closing) {
      return;
    }
    closing = true;
    close().then(() => process.exit(0), (error) => fail('CLOUD_EVAL_LAUNCHER_CLOSE_FAILED', error instanceof Error ? error.stack : String(error)));
  });
}

function fail(code, message) {
  process.stderr.write(`${code}: ${message}\n`);
  process.exit(2);
}
