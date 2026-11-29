import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import { createMediaEngine } from '@gorenku/studio-engines';
import { FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAssetFileCommand } from './commands/asset-file/commands.js';
import { runGenerationCommand } from './commands/generation/command.js';
import { runStudioCommand } from './commands/studio/index.js';
import { runRenkuCli, type RenkuCliIo } from './cli.js';

vi.mock('./commands/generation/command.js', () => ({
  runGenerationCommand: vi.fn(),
}));
vi.mock('./commands/asset-file/commands.js', () => ({
  runAssetFileCommand: vi.fn(),
}));
vi.mock('./commands/studio/index.js', () => ({
  runStudioCommand: vi.fn(),
}));

describe('Renku CLI command surfaces', () => {
  beforeEach(() => {
    vi.mocked(runGenerationCommand).mockReset();
    vi.mocked(runGenerationCommand).mockResolvedValue(0);
    vi.mocked(runAssetFileCommand).mockReset();
    vi.mocked(runAssetFileCommand).mockResolvedValue(0);
    vi.mocked(runStudioCommand).mockReset();
    vi.mocked(runStudioCommand).mockResolvedValue(0);
  });

  it('preserves an upgrade failure and its located recovery diagnostics', async () => {
    const { io, stdout, stderr } = createIo();
    const issues = [createDiagnosticError('PROJECT_DATA046', 'flush backup: access denied (EPERM, fsync)',
      { path: ['backup'], filePath: '/project/.renku/backup.sqlite', context: 'flush backup' })];
    vi.mocked(runStudioCommand).mockRejectedValue(new StructuredError({ code: 'PROJECT_DATA046',
      message: 'Could not create a pre-migration backup. Migration was not started.', issues,
      suggestion: 'Check the backup destination and retry.' }));
    expect(await runRenkuCli(['studio', 'start', '--json'], { io })).toBe(1);
    expect(stdout).not.toHaveBeenCalled();
    expect(JSON.parse(stderr.mock.calls[0]![0])).toMatchObject({ valid: false,
      error: { code: 'PROJECT_DATA046', suggestion: 'Check the backup destination and retry.' },
      issues: [{ code: 'PROJECT_DATA046', severity: 'error', message: 'flush backup: access denied (EPERM, fsync)',
        location: { path: ['backup'], filePath: '/project/.renku/backup.sqlite', context: 'flush backup' } }] });
  });

  it.each([
    { flags: [], noBrowser: false },
    { flags: ['--no-browser'], noBrowser: true },
  ])('passes Studio browser intent for $flags', async ({ flags, noBrowser }) => {
    const { io, stderr } = createIo();
    await expect(runRenkuCli(['studio', 'start', ...flags], { io })).resolves.toBe(0);
    expect(stderr).not.toHaveBeenCalled();
    expect(runStudioCommand).toHaveBeenCalledWith(expect.objectContaining({
      input: ['start'],
      noBrowser,
    }));
  });

  it('passes repeated bundled indexes and revision preconditions without a Project', async () => {
    const { io } = createIo();
    await expect(runRenkuCli([
      'generation', 'models', 'list', '--route-index', 'acme.json',
      '--route-index', 'globex.json', '--json',
    ], { io })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenLastCalledWith(expect.objectContaining({
      input: ['models', 'list'],
      flags: expect.objectContaining({ routeIndex: ['acme.json', 'globex.json'] }),
    }));
    await runRenkuCli(['generation', 'models', 'import', '--file', 'route.json',
      '--if-revision', 'absent', '--json'], { io });
    expect(runGenerationCommand).toHaveBeenLastCalledWith(expect.objectContaining({
      input: ['models', 'import'],
      flags: expect.objectContaining({ file: 'route.json', ifRevision: 'absent' }),
    }));
  });

  it('hands a runtime-composed media engine and provider catalog to the generation commands', async () => {
    const { io } = createIo();
    const mediaEngine = createMediaEngine([]);
    const providerCatalog = FICTIONAL_PROVIDER_DESCRIPTORS;
    await expect(runRenkuCli(['generation', 'models', 'list'], { io, mediaEngine, providerCatalog })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenLastCalledWith(expect.objectContaining({ mediaEngine, providerCatalog }));
    await expect(runRenkuCli(['generation', 'models', 'list'], { io })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenLastCalledWith(expect.objectContaining({ mediaEngine: undefined, providerCatalog: undefined }));
  });

  it('reads empty credential status through the top-level CLI without a Project', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-credentials-cli-'));
    try {
      const { io, stdout } = createIo();
      await expect(runRenkuCli(['credentials', 'status', '--json'], {
        io, homeDir, providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
      })).resolves.toBe(0);
      const status = JSON.parse(stdout.mock.calls[0]![0]);
      expect(status.providers.map(({ provider, configured }: { provider: string; configured: boolean }) => ({ provider, configured })))
        .toEqual([{ provider: 'acme', configured: false }, { provider: 'globex', configured: false }]);
    } finally {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });

  it('passes repeated Preview files in command-line order', async () => {
    const { io } = createIo();
    await expect(runRenkuCli([
      'generation', 'preview', 'show',
      '--file', 'tmp/operations/media-generation/first.json',
      '--file', 'tmp/operations/media-generation/second.json',
      '--json',
    ], { io })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenCalledWith(expect.objectContaining({
      input: ['preview', 'show'],
      flags: expect.objectContaining({
        file: [
          'tmp/operations/media-generation/first.json',
          'tmp/operations/media-generation/second.json',
        ],
      }),
    }));
  });

  it.each([['validate'], ['estimate'], ['prepare']])('passes repeated generation %s files in command-line order', async (command) => {
    const { io } = createIo();
    await expect(runRenkuCli(['generation', command, '--file', 'first.json', '--file', 'second.json', '--json'], { io })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenCalledWith(expect.objectContaining({
      input: [command],
      flags: expect.objectContaining({ file: ['first.json', 'second.json'] }),
    }));
  });

  it('passes repeated generation context targets and sections in command-line order', async () => {
    const { io } = createIo();
    await expect(runRenkuCli([
      'generation', 'context', '--purpose', 'cast.profile',
      '--target', 'cast:cast_b', '--target', 'cast:cast_a',
      '--section', 'media', '--section', 'target-context',
    ], { io })).resolves.toBe(0);
    expect(runGenerationCommand).toHaveBeenCalledWith(expect.objectContaining({
      input: ['context'],
      flags: expect.objectContaining({ target: ['cast:cast_b', 'cast:cast_a'], section: ['media', 'target-context'], listSections: false }),
    }));
  });

  it('refuses a repeated --asset-file, --scene or --target on a command that takes one, before running it', async () => {
    for (const args of [
      ['asset', 'select', '--asset-file', 'a', '--asset-file', 'b'],
      ['shot-plan', 'create', '--scene', 'a', '--scene', 'b'],
      ['asset', 'select', '--target', 'look:a', '--target', 'look:b'],
    ]) {
      const { io, stderr } = createIo();
      await expect(runRenkuCli([...args, '--json'], { io })).resolves.toBe(1);
      expect(JSON.parse(stderr.mock.calls[0]![0])).toMatchObject({ error: { code: 'CLI154' } });
    }
    expect(runAssetFileCommand).not.toHaveBeenCalled();
  });

  it('passes Asset pagination flags to the focused command', async () => {
    const { io } = createIo();
    await expect(runRenkuCli([
      'asset', 'list',
      '--project', 'movie',
      '--owner', 'project',
      '--limit', '200',
      '--cursor', 'cursor_1',
      '--json',
    ], { io })).resolves.toBe(0);
    expect(runAssetFileCommand).toHaveBeenCalledWith(expect.objectContaining({
      input: ['list'],
      flags: expect.objectContaining({
        limit: 200,
        cursor: 'cursor_1',
      }),
    }));
  });

  it('documents generation discovery and revision flags in help', async () => {
    const { io, stdout } = createIo();
    await expect(runRenkuCli(['--help'], { io })).resolves.toBe(0);
    const help = stdout.mock.calls.flat().join('\n');
    expect(help).toContain('generation           Discover models, read or write personal model guides, link default models, list route options, read context, read or record schemas, price, estimate, validate, preview, execute, or recover');
    expect(help).toContain('--route-index');
    expect(help).toContain('--if-revision');
  });

  it('rejects the removed simulation flag as unknown', async () => {
    const { io, stderr } = createIo();
    await expect(runRenkuCli([
      'generation', 'execute', '--file', 'request.json', '--simulate', '--json',
    ], { io })).resolves.toBe(1);
    expect(runGenerationCommand).not.toHaveBeenCalled();
    expect(JSON.parse(stderr.mock.calls[0]![0])).toMatchObject({
      valid: false,
      error: { code: 'CLI005' },
    });
  });
});

function createIo() {
  const stdout = vi.fn();
  const stderr = vi.fn();
  const io: RenkuCliIo = {
    stdout: { log: stdout },
    stderr: { error: stderr },
  };
  return { io, stdout, stderr };
}
