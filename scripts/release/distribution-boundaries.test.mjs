import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Plan 0272: setup changes a person's AI apps only through the apps' own
// commands, and the earlier plugin source is named in one place.
const distribution = fileURLToPath(new URL('../../distribution/', import.meta.url));

function distributionFiles(directory = distribution) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? distributionFiles(file) : [file];
  });
}

function filesMatching(pattern) {
  return distributionFiles()
    .filter((file) => pattern.test(readFileSync(file, 'utf8')))
    .map((file) => path.relative(distribution, file).split(path.sep).join('/'));
}

test('only the earlier plugin source file names the earlier source', () => {
  assert.deepEqual(filesMatching(/GoRenku\/studio-skills/i), ['earlier-plugin-source.mjs']);
});

test('no distribution file names a Claude settings file', () => {
  // Claude's settings.json and settings.local.json, ~/.claude.json, and the ~/.claude folder that holds them.
  assert.deepEqual(filesMatching(/settings(?:\.local)?\.json|\.claude\.json|['"`/\\]\.claude['"`/\\]/), []);
});
