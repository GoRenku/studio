import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { resolveRenkuProviderCredential } from './resolver.js';
import {
  readProviderCredentialStore,
  resolveProviderCredentialFilePath,
  writeProviderCredentials,
} from './store.js';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      fs.rm(root, { recursive: true, force: true })
    )
  );
});

describe('provider credential store', () => {
  it('projects sanitized configured status from the Core-owned credential file', async () => {
    const options = await createOptions();
    await writeEnvironmentFile(
      options.homeDir,
      'ACME_API_KEY="saved-acme-key"\n'
    );

    await expect(readProviderCredentialStore(options)).resolves.toEqual({
      providers: [
        { provider: 'acme', configured: true },
        { provider: 'globex', configured: false },
      ],
    });
  });

  it('ignores exported values and resolves only the Renku-saved key', async () => {
    const options = await createOptions();
    await writeEnvironmentFile(options.homeDir, 'ACME_API_KEY="saved-acme-key"\n');
    const originalValue = process.env.ACME_API_KEY;
    process.env.ACME_API_KEY = 'exported-acme-key';
    try {
      await expect(resolveRenkuProviderCredential('acme', options)).resolves.toBe('saved-acme-key');
    } finally {
      if (originalValue === undefined) {
        delete process.env.ACME_API_KEY;
      } else {
        process.env.ACME_API_KEY = originalValue;
      }
    }
  });

  it('preserves unmanaged content and writes owner-only managed values', async () => {
    const options = await createOptions();
    await writeEnvironmentFile(
      options.homeDir,
      [
        '# Provider configuration',
        'UNMANAGED_VALUE=keep-me',
        '',
        'ACME_API_KEY=old-value',
        'ACME_API_KEY=duplicate-value',
        'GLOBEX_API_KEY=keep-globex',
        '',
      ].join('\n')
    );

    await writeProviderCredentials(
      [{ provider: 'acme', value: 'new-acme-value' }],
      options
    );

    const filePath = resolveProviderCredentialFilePath(options);
    const contents = await fs.readFile(filePath, 'utf8');
    expect(contents).toContain('# Provider configuration\n');
    expect(contents).toContain('UNMANAGED_VALUE=keep-me\n');
    expect(contents.match(/ACME_API_KEY=/g)).toHaveLength(1);
    expect(contents).toContain('ACME_API_KEY="new-acme-value"\n');
    expect(contents).toContain('GLOBEX_API_KEY="keep-globex"\n');
    if (process.platform !== 'win32') {
      expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
    }
  });

  it('returns replacements on consecutive resolver lookups', async () => {
    const options = await createOptions();
    await writeProviderCredentials(
      [{ provider: 'acme', value: 'first-value' }],
      options
    );
    await expect(resolveRenkuProviderCredential('acme', options)).resolves.toBe('first-value');

    await writeProviderCredentials(
      [{ provider: 'acme', value: 'second-value' }],
      options
    );
    await expect(resolveRenkuProviderCredential('acme', options)).resolves.toBe('second-value');
  });

  it('leaves the original file intact when atomic replacement fails', async () => {
    const options = await createOptions();
    await writeEnvironmentFile(
      options.homeDir,
      '# keep this document\nACME_API_KEY="original-value"\n'
    );
    const filePath = resolveProviderCredentialFilePath(options);
    const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(
      new Error('injected rename failure')
    );

    await expect(
      writeProviderCredentials(
        [{ provider: 'acme', value: 'replacement-value' }],
        options
      )
    ).rejects.toMatchObject({ operation: 'write' });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '# keep this document\nACME_API_KEY="original-value"\n'
    );
    expect(
      (await fs.readdir(path.dirname(filePath))).filter((entry) =>
        entry.endsWith('.tmp')
      )
    ).toEqual([]);
    rename.mockRestore();
  });

  it('does not expose keys of providers outside the catalog', async () => {
    const options = await createOptions();
    await writeEnvironmentFile(options.homeDir, 'UNLISTED_PROVIDER_KEY=saved-value\n');
    await expect(readProviderCredentialStore(options)).resolves.toEqual({
      providers: [
        { provider: 'acme', configured: false },
        { provider: 'globex', configured: false },
      ],
    });
    await expect(resolveRenkuProviderCredential('unlisted-provider', options)).resolves.toBeNull();
  });
});

async function createOptions() {
  const homeDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'renku-provider-credentials-')
  );
  temporaryRoots.push(homeDir);
  return { homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG };
}

async function writeEnvironmentFile(
  homeDir: string,
  contents: string
): Promise<void> {
  const filePath = resolveProviderCredentialFilePath({ homeDir });
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, contents, 'utf8');
}
