import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('Core server architecture boundaries', () => {
  it('keeps generation domain code inside Core and independent from adapters', async () => {
    const folder = join(dirname(fileURLToPath(import.meta.url)), 'generation');
    const files = await sourceFiles(folder);
    const sources = await Promise.all(files.map((file) => readFile(file, 'utf8')));

    expect(sources.join('\n')).not.toMatch(/packages\/(?:cli|studio)\//);
    expect(sources.join('\n')).not.toMatch(/from ['"](?:react|hono|meow)['"]/);
  });

  it('keeps FDX parsing server-only and confines XML library imports to the parser boundary', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const fdxFiles = await sourceFiles(join(serverFolder, 'screenplay', 'fdx'));
    const fdxSources = await Promise.all(
      fdxFiles.map(async (file) => ({ file, source: await readFile(file, 'utf8') })),
    );
    expect(fdxSources.map((entry) => entry.source).join('\n')).not.toMatch(
      /from ['"](?:react|hono|meow)['"]/,
    );
    expect(
      fdxSources
        .filter((entry) => entry.source.includes("from '@rgrove/parse-xml'"))
        .every((entry) => entry.file.includes('/parser/')),
    ).toBe(true);

    const clientFiles = await sourceFiles(join(serverFolder, '..', 'client'));
    const clientSources = await Promise.all(
      clientFiles.map((file) => readFile(file, 'utf8')),
    );
    expect(clientSources.join('\n')).not.toMatch(/screenplay\/fdx/);
  });

  it('sends usage statistics only from the Core telemetry module', async () => {
    const packagesFolder = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const telemetryFolder = join(dirname(fileURLToPath(import.meta.url)), 'telemetry');
    const senders: string[] = [];
    for (const packageName of ['core', 'cli', 'codex', 'studio']) {
      for (const file of await packageSourceFiles(join(packagesFolder, packageName))) {
        if ((await readFile(file, 'utf8')).includes('i.posthog.com')) {
          senders.push(file);
        }
      }
    }
    expect(senders.length).toBeGreaterThan(0);
    expect(senders.filter((file) => !file.startsWith(telemetryFolder))).toEqual([]);
  });

  it('reads stored profile descriptions only through the database access layer', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const importers: string[] = [];
    for (const file of await sourceFiles(serverFolder)) {
      if (/from ['"][./]*profile-descriptions\/validator\.js['"]/.test(await readFile(file, 'utf8'))) {
        importers.push(file);
      }
    }
    expect(importers.length).toBeGreaterThan(0);
    expect(
      importers.filter((file) => !file.startsWith(join(serverFolder, 'database', 'access'))),
    ).toEqual([]);
  });

  it('reads and writes the stored character arc column only inside the character arcs module', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const arcFolder = join(serverFolder, 'character-arcs');
    const outside: string[] = [];
    for (const file of await sourceFiles(serverFolder)) {
      if (file.startsWith(arcFolder)) {
        continue;
      }
      const source = await readFile(file, 'utf8');
      if (/castMembers\.characterArc\b/.test(source) || /from ['"][./]*character-arcs\/validation\.js['"]/.test(source)) {
        outside.push(file);
      }
    }
    expect(outside).toEqual([]);
  });

  it('reads and writes the stored staging documents only inside their own modules', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const owners: Array<{ folder: string; column: RegExp }> = [
      { folder: join(serverFolder, 'shot-plan-staging'), column: /\bshotPlanStagings\.stagingJson\b|stagingJson:/ },
      { folder: join(serverFolder, 'location-set-layouts'), column: /\blocations\.setLayout\b/ },
      { folder: join(serverFolder, 'stand-ins'), column: /\b(?:castMembers|props)\.standIn\b/ },
    ];
    const outside: string[] = [];
    for (const file of await sourceFiles(serverFolder)) {
      if (file.startsWith(join(serverFolder, 'schema'))) {
        continue;
      }
      const source = await readFile(file, 'utf8');
      for (const owner of owners) {
        if (!file.startsWith(owner.folder) && owner.column.test(source)) {
          outside.push(file);
        }
      }
    }
    expect(outside).toEqual([]);
  });

  it('leaves 3D rendering and video encoding to the browser', async () => {
    const packagesFolder = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const importers: string[] = [];
    for (const packageName of ['core', 'cli']) {
      for (const file of await packageSourceFiles(join(packagesFolder, packageName))) {
        if (/from ['"](?:three|mediabunny)(?:\/[^'"]*)?['"]/.test(await readFile(file, 'utf8'))) {
          importers.push(file);
        }
      }
    }
    expect(importers).toEqual([]);
  });

  it('keeps Core independent from Engines', async () => {
    const coreFolder = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sources = await Promise.all(
      (await sourceFiles(coreFolder)).map((file) => readFile(file, 'utf8')),
    );
    expect(sources.join('\n')).not.toMatch(
      /from ['"]@gorenku\/studio-engines['"]/,
    );
  });

  it('leaves image pixel work to agents', async () => {
    const coreFolder = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sources = await Promise.all(
      (await sourceFiles(coreFolder)).map((file) => readFile(file, 'utf8')),
    );
    expect(sources.join('\n')).not.toMatch(
      /from ['"](?:sharp|jimp|canvas|@napi-rs\/canvas|pngjs|jpeg-js)['"]/,
    );
  });

  it('keeps Cloudflare out of Core', async () => {
    const coreFolder = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sources = await Promise.all(
      (await sourceFiles(coreFolder)).map((file) => readFile(file, 'utf8')),
    );
    expect(sources.join('\n')).not.toMatch(/from ['"](?:cloudflare:[^'"]*|@cloudflare\/[^'"]*|wrangler(?:\/[^'"]*)?)['"]/);
  });

  it('leaves WebSocket transports to the editions that hold the connections', async () => {
    const coreFolder = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sources = await Promise.all(
      (await sourceFiles(coreFolder)).map((file) => readFile(file, 'utf8')),
    );
    const source = sources.join('\n');
    expect(source).not.toMatch(/from ['"](?:ws|@hono\/node-ws|hono\/ws)['"]/);
    expect(source).not.toMatch(/new WebSocket(?:Server|Pair)?\(|\.acceptWebSocket\(/);
  });

  it('keeps Core independent from the Codex panel runtime', async () => {
    const coreFolder = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sources = await Promise.all(
      (await sourceFiles(coreFolder)).map((file) => readFile(file, 'utf8')),
    );
    expect(sources.join('\n')).not.toMatch(/from ['"]@gorenku\/studio-codex(?:\/[^'"]*)?['"]/);
  });

  it('keeps media generation context independent from provider and UI capabilities', async () => {
    const folder = join(dirname(fileURLToPath(import.meta.url)), 'media-generation-context');
    const sources = await Promise.all(
      (await sourceFiles(folder)).map((file) => readFile(file, 'utf8')),
    );
    const source = sources.join('\n');

    expect(source).not.toMatch(/from ['"](?:@gorenku\/studio-engines|react|hono|meow)['"]/);
    expect(source).not.toMatch(/provider-credentials|provider-registry|supported-models/);
  });
});

describe('Project database boundary', () => {
  it('opens Project databases only inside the database layer, through the host everywhere else', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const databaseFolder = join(serverFolder, 'database');
    const testingFolder = join(serverFolder, 'testing');
    const offenders: string[] = [];
    for (const file of await sourceFiles(serverFolder)) {
      if (file.startsWith(databaseFolder) || file.startsWith(testingFolder)) {
        continue;
      }
      for (const statement of valueImports(await readFile(file, 'utf8'))) {
        if (/\/database\/lifecycle\/(?:store|migrator)\.js$|^better-sqlite3$|^drizzle-orm\/better-sqlite3$/.test(statement)) {
          offenders.push(`${file.slice(serverFolder.length + 1)} imports ${statement}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('Computer file system boundary', () => {
  it('reaches this computer\'s files only from local implementations and local-only modules', async () => {
    const serverFolder = dirname(fileURLToPath(import.meta.url));
    const allowedPrefixes = [
      // Local implementations of the host contracts.
      'project-files/local-',
      'account-state/local-',
      'product-files/local-',
      'database/',
      // Local-only modules, which never run in the cloud edition.
      'installation/',
      'telemetry/',
      'provider-credentials/',
      'cloud-account/',
      'studio-coordination/runtime-descriptor.ts',
      // Local-only: installing the sample film into a Project Library folder
      // on this computer, from its downloaded archive.
      'sample-film/',
      'files/path-existence.ts',
      // Test support.
      'testing/',
    ];
    const offenders: string[] = [];
    for (const file of await sourceFiles(serverFolder)) {
      const modulePath = relative(serverFolder, file).split(sep).join('/');
      if (allowedPrefixes.some((prefix) => modulePath.startsWith(prefix))) {
        continue;
      }
      for (const statement of valueImports(await readFile(file, 'utf8'))) {
        if (/^(?:node:)?fs(?:\/promises)?$/.test(statement)) {
          offenders.push(`${modulePath} imports ${statement}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** The specifiers of import statements that bring in values, not only types. */
function valueImports(source: string): string[] {
  const specifiers: string[] = [];
  for (const match of source.matchAll(/^import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm)) {
    const [, typeOnly, clause, specifier] = match;
    if (typeOnly) {
      continue;
    }
    const names = /^\{([\s\S]*)\}$/.exec(clause!.trim())?.[1];
    if (names !== undefined && names.split(',').map((name) => name.trim()).filter(Boolean).every((name) => name.startsWith('type '))) {
      continue;
    }
    specifiers.push(specifier!);
  }
  return specifiers;
}

async function packageSourceFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      return ['node_modules', 'dist', 'dist-server', 'dist-codex'].includes(entry.name) ? [] : packageSourceFiles(path);
    }
    return /\.(?:ts|tsx|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  }));
  return nested.flat();
}

async function sourceFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  }));
  return nested.flat();
}
