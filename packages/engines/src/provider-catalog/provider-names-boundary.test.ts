import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createMediaProviders } from '../providers/media-providers.js';
import { listProviderDescriptors } from './catalog.js';

/**
 * Provider names live only in Engines and the skills (ADR 0114, ADR 0138).
 * The names come from Engines itself: each provider's id, label, key
 * variable and temporary file hosts. Nobody keeps a list by hand.
 */
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const SCANNED_PACKAGES = ['core', 'cli', 'studio', 'codex', 'sandbox', 'front-door', 'diagnostics']
  .map((name) => `packages/${name}`);

/**
 * The places that keep provider names on purpose: one-way migrations that
 * convert real development data, and the opt-in paid provider tests, which
 * run against real providers.
 */
const KEPT_ON_PURPOSE = [
  'packages/core/drizzle/',
  'packages/core/src/server/database/lifecycle/migration-',
  'packages/core/src/server/commands/migrate-database.test.ts',
  'packages/cli/tests/e2e/',
];

interface NameHit {
  file: string;
  line: number;
  name: string;
}

function providerNames(): string[] {
  const descriptors = listProviderDescriptors();
  return [...new Set([
    ...descriptors.flatMap((descriptor) => [
      descriptor.id,
      descriptor.label,
      descriptor.environmentVariable,
      ...descriptor.temporaryMediaHosts,
    ]),
    ...createMediaProviders().flatMap((provider) => [provider.id, provider.label]),
  ])];
}

/** Whole-word, case-sensitive: a name next to a letter, digit or underscore is part of another word. */
function nameMatcher(names: readonly string[]): RegExp {
  const alternatives = [...names]
    .sort((left, right) => right.length - left.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![A-Za-z0-9_])(?:${alternatives.join('|')})(?![A-Za-z0-9_])`, 'g');
}

function findNames(file: string, contents: string, matcher: RegExp): NameHit[] {
  return contents.split('\n').flatMap((text, index) =>
    [...text.matchAll(matcher)].map((match) => ({ file, line: index + 1, name: match[0] })));
}

function scannedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z', '--', ...SCANNED_PACKAGES], { cwd: repositoryRoot, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file.length > 0 && !KEPT_ON_PURPOSE.some((kept) => file.startsWith(kept)));
}

describe('provider names stay in Engines', () => {
  const names = providerNames();
  const matcher = nameMatcher(names);

  it('finds every provider name it checks for', () => {
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(findNames('sample.ts', `const value = '${name}';`, matcher)).toEqual([{ file: 'sample.ts', line: 1, name }]);
    }
  });

  it('finds no provider name outside Engines and the skills', () => {
    const hits = scannedFiles().flatMap((file) => {
      let bytes: Buffer;
      try {
        bytes = readFileSync(path.join(repositoryRoot, file));
      } catch {
        return [];
      }
      // Binary files, such as images carrying their generator's metadata, are not source.
      return bytes.includes(0) ? [] : findNames(file, bytes.toString('utf8'), matcher);
    });
    expect(hits.map((hit) => `${hit.file}:${hit.line} ${hit.name}`)).toEqual([]);
  });
});
