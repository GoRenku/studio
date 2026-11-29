import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import {
  readProviderCredentials,
  updateProviderCredentials,
} from './service.js';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      fs.rm(root, { recursive: true, force: true })
    )
  );
});

describe('provider credential service', () => {
  it('returns the exact sanitized Settings resource', async () => {
    const homeDir = await createHome();
    await writeCredentialFile(
      homeDir,
      'ACME_API_KEY="saved-acme-secret"\nUNLISTED_PROVIDER_KEY="saved-unlisted-secret"\n'
    );

    const resource = await readProviderCredentials({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG });

    expect(resource).toEqual({
      providers: [
        {
          provider: 'acme',
          label: 'Acme',
          configured: true,
        },
        {
          provider: 'globex',
          label: 'Globex',
          configured: false,
        },
      ],
    });
    expect(JSON.stringify(resource)).not.toContain('saved-acme-secret');
  });

  it('applies one validated multi-provider update and returns post-write status', async () => {
    const homeDir = await createHome();
    await writeCredentialFile(
      homeDir,
      '# Keep this comment\nUNMANAGED=keep\nGLOBEX_API_KEY=old-value\n'
    );

    const resource = await updateProviderCredentials({
      homeDir,
      update: {
        changes: [
          { provider: 'acme', value: '  acme-value  ' },
          {
            provider: 'globex',
            value: 'globex-value',
          },
        ],
      },
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });

    expect(resource.providers.map((provider) => provider.configured)).toEqual([
      true,
      true,
    ]);
    const credentialPath = resolveCredentialPath(homeDir);
    const contents = await fs.readFile(credentialPath, 'utf8');
    expect(contents).toContain('# Keep this comment\n');
    expect(contents).toContain('UNMANAGED=keep\n');
    expect(contents).toContain('ACME_API_KEY="acme-value"\n');
    expect(contents).toContain('GLOBEX_API_KEY="globex-value"\n');
    expect(contents).not.toContain('old-value');
    expect((await fs.stat(credentialPath)).mode & 0o777).toBe(0o600);
  });

  it.each([
    {
      name: 'empty update',
      changes: [],
      issuePath: ['changes'],
    },
    {
      name: 'unknown provider',
      changes: [
        { provider: 'unknown-provider', value: 'value' },
      ],
      issuePath: ['changes', '0', 'provider'],
    },
    {
      name: 'blank key',
      changes: [{ provider: 'acme', value: '   ' }],
      issuePath: ['changes', '0', 'value'],
    },
    {
      name: 'multiline key',
      changes: [{ provider: 'acme', value: 'one\ntwo' }],
      issuePath: ['changes', '0', 'value'],
    },
    {
      name: 'carriage-return key',
      changes: [{ provider: 'acme', value: 'one\rtwo' }],
      issuePath: ['changes', '0', 'value'],
    },
    {
      name: 'NUL key',
      changes: [{ provider: 'acme', value: 'one\0two' }],
      issuePath: ['changes', '0', 'value'],
    },
    {
      name: 'duplicate provider',
      changes: [
        { provider: 'acme', value: 'one' },
        { provider: 'acme', value: 'two' },
      ],
      issuePath: ['changes', '1', 'provider'],
    },
  ])('rejects $name before writing', async ({ changes, issuePath }) => {
    const homeDir = await createHome();
    await writeCredentialFile(homeDir, 'ACME_API_KEY="original-value"\n');

    let caught: unknown;
    try {
      await updateProviderCredentials({
        homeDir,
        update: { changes } as never,
        providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: 'PROVIDER_CREDENTIALS001' });
    expect(
      (caught as { issues: Array<{ location: { path: string[] } }> }).issues.some(
        (issue) => JSON.stringify(issue.location.path) === JSON.stringify(issuePath)
      )
    ).toBe(true);
    expect(await fs.readFile(resolveCredentialPath(homeDir), 'utf8')).toBe(
      'ACME_API_KEY="original-value"\n'
    );
  });

  it('maps an invalid credential path to a structured read error', async () => {
    const homeDir = await createHome();
    await fs.mkdir(resolveCredentialPath(homeDir), { recursive: true });

    await expect(readProviderCredentials({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG })).rejects.toMatchObject({
      code: 'PROVIDER_CREDENTIALS002',
    });
  });

  it('replaces the saved key even when the process exports a different value', async () => {
    const homeDir = await createHome();
    await writeCredentialFile(homeDir, 'ACME_API_KEY="original-value"\n');
    const originalExport = process.env.ACME_API_KEY;
    process.env.ACME_API_KEY = 'environment-value';
    try {
      const resource = await updateProviderCredentials({
        homeDir,
        update: {
          changes: [{ provider: 'acme', value: 'replacement' }],
        },
        providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      });
      expect(resource.providers[0]).toMatchObject({ configured: true });
      expect(await fs.readFile(resolveCredentialPath(homeDir), 'utf8')).toContain(
        'ACME_API_KEY="replacement"'
      );
    } finally {
      if (originalExport === undefined) {
        delete process.env.ACME_API_KEY;
      } else {
        process.env.ACME_API_KEY = originalExport;
      }
    }
  });
});

async function createHome(): Promise<string> {
  const homeDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'renku-core-provider-credentials-')
  );
  temporaryRoots.push(homeDir);
  return homeDir;
}

async function writeCredentialFile(
  homeDir: string,
  contents: string
): Promise<void> {
  const credentialPath = resolveCredentialPath(homeDir);
  await fs.mkdir(path.dirname(credentialPath), { recursive: true });
  await fs.writeFile(credentialPath, contents, 'utf8');
}

function resolveCredentialPath(homeDir: string): string {
  return path.join(homeDir, '.config', 'renku', '.env');
}
