import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ACME_PROVIDER_ID, FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { createCatalogContext, createExecutionContext } from './engine-context.js';

const providerCatalog = FICTIONAL_PROVIDER_DESCRIPTORS;
const providerIds = [ACME_PROVIDER_ID];

let homeDir: string;

beforeEach(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-engine-context-'));
  const configDir = path.join(homeDir, '.config', 'renku');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(path.join(configDir, '.env'), 'ACME_API_KEY=test-key\n', 'utf8');
});

afterEach(async () => {
  await fs.rm(homeDir, { recursive: true, force: true });
});

it('writes provider metadata under the Renku state directory and never under config', async () => {
  const configBefore = await listFiles(path.join(homeDir, '.config'));
  const context = await createCatalogContext({
    provider: ACME_PROVIDER_ID,
    providerCatalog,
    homeDir,
    signal: new AbortController().signal,
  });

  await context.metadataCache.write(
    { provider: ACME_PROVIDER_ID, model: 'fictional/model', url: 'https://example.test/schema' },
    { body: { ok: true }, fetchedAt: '2026-10-12T00:00:00.000Z' },
  );

  expect(await listFiles(path.join(homeDir, '.config'))).toEqual(configBefore);
  const stateFiles = await listFiles(path.join(homeDir, '.local', 'state', 'renku'));
  expect(stateFiles).toHaveLength(1);
  expect(stateFiles[0]).toMatch(/^cache\/provider-metadata\/[0-9a-f]{64}\.json$/);
});

it('F2: gives catalog reads a context with no key when none is saved, and generation alone requires one', async () => {
  const emptyHome = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-engine-context-keyless-'));
  try {
    const signal = new AbortController().signal;
    for (const { id } of providerCatalog) {
      expect(await createCatalogContext({ provider: id, providerCatalog, homeDir: emptyHome, signal })).not.toHaveProperty('credential');
    }
    expect(await createCatalogContext({ provider: 'initech', providerCatalog, homeDir: emptyHome, signal })).not.toHaveProperty('credential');
    await expect(createExecutionContext({ provider: ACME_PROVIDER_ID, providerCatalog, providerIds, homeDir: emptyHome, signal, outputDirectory: emptyHome }))
      .rejects.toMatchObject({ code: 'PROVIDER_CREDENTIALS004', message: 'Acme credentials are not configured.', suggestion: expect.stringContaining('ACME_API_KEY') });
  } finally {
    await fs.rm(emptyHome, { recursive: true, force: true });
  }
});

it('sends the saved key with catalog reads and generation', async () => {
  const signal = new AbortController().signal;
  await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'ACME_API_KEY=saved-key\n', 'utf8');
  await expect(createCatalogContext({ provider: ACME_PROVIDER_ID, providerCatalog, homeDir, signal })).resolves.toMatchObject({ credential: 'saved-key' });
  await expect(createExecutionContext({ provider: ACME_PROVIDER_ID, providerCatalog, providerIds, homeDir, signal, outputDirectory: homeDir }))
    .resolves.toMatchObject({ credential: 'saved-key', outputDirectory: homeDir });
});

it('refuses generation for a provider outside the catalog or one the media engine does not run', async () => {
  const signal = new AbortController().signal;
  await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'ACME_API_KEY=saved-key\nGLOBEX_API_KEY=saved-key\n', 'utf8');
  await expect(createExecutionContext({ provider: 'initech', providerCatalog, providerIds, homeDir, signal, outputDirectory: homeDir }))
    .rejects.toMatchObject({ code: 'ENGINE_PROVIDER_UNSUPPORTED' });
  await expect(createExecutionContext({ provider: 'globex', providerCatalog, providerIds, homeDir, signal, outputDirectory: homeDir }))
    .rejects.toMatchObject({ code: 'ENGINE_PROVIDER_UNSUPPORTED' });
});

async function listFiles(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}
