// Serves Renku Cloud for agent evals (Q3) on loopback until stopped, for
// studio-skills' `pnpm eval:cloud`. Test-only: nothing in src/ imports it.
//
//   node --experimental-transform-types tests/evals/serve-cloud-for-evals.mjs \
//     --fixture small-film --workspace <dir> --skills-root <studio-skills> \
//     [--agent-files <set>]... [--provider-job-ms <ms>]
//
// When everything is listening it prints one JSON line with the addresses
// (CloudForEvalsAddresses) and keeps serving; SIGTERM or SIGINT closes it and
// removes the fixture project. Run `pnpm build` first: commands run the built
// packages, as the sandbox image does. The sandbox source and the Q1 harness
// are TypeScript, so Node transforms them; the hooks below resolve their `.js`
// imports to the `.ts` files beside them and map the fictional provider to
// Engines' build, as vitest.integration.config.ts does.
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

if (process.features.typescript !== 'transform') {
  process.stderr.write('EVAL_LAUNCHER_NODE_FLAGS: run with node --experimental-transform-types.\n');
  process.exit(2);
}

const ENGINES_TESTING = new URL('../../../engines/dist/testing/fictional-provider.js', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@gorenku/studio-engines/testing') {
      return { url: ENGINES_TESTING, shortCircuit: true };
    }
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.endsWith('.ts')) {
      const source = new URL(`${specifier.slice(0, -3)}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(source))) {
        return { url: source.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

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
if (missing.length > 0 || !Number.isInteger(providerJobMs) || providerJobMs < 0) {
  process.stderr.write(`EVAL_LAUNCHER_ARGUMENTS_INVALID: ${missing.length > 0 ? `missing --${missing.join(', --')}` : '--provider-job-ms must be a whole number of milliseconds'}.\n`);
  process.exit(2);
}

const { startCloudForEvals } = await import('./cloud-for-evals.ts');
const cloud = await startCloudForEvals({
  fixture: values.fixture,
  workspace: path.resolve(values.workspace),
  skillsRoot: path.resolve(values['skills-root']),
  agentFiles: values['agent-files'],
  providerJobMs,
});
const { close, ...addresses } = cloud;
process.stdout.write(`${JSON.stringify(addresses)}\n`);

let closing = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    if (closing) {
      return;
    }
    closing = true;
    close().then(() => process.exit(0), (error) => {
      process.stderr.write(`EVAL_LAUNCHER_CLOSE_FAILED: ${error instanceof Error ? error.stack : String(error)}\n`);
      process.exit(1);
    });
  });
}
