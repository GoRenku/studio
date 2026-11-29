import { expect, it, vi } from 'vitest';
import { runMediaCommand } from './media-command.js';

const report = vi.hoisted(() => ({ valid: true, purpose: 'shot.image',
  assetFile: { id: 'asset_one', projectRelativePath: 'media/shot.png',
    generationProvenance: { prompt: 'Exact recipe' } },
  generationProvenance: { prompt: 'Exact recipe' } }));
vi.mock('@gorenku/studio-core/server', () => ({ createProjectDataService: () => ({}) }));
vi.mock('./media-import/command.js', () => ({ mediaImportCommandHandler: {
  path: ['import'], run: async () => report,
} }));

it('selects compact completion by default and preserves the full JSON contract', async () => {
  const log = vi.fn();
  const options = { input: ['import'], flags: {}, io: { stdout: { log }, stderr: { error: vi.fn() } } };
  expect(await runMediaCommand({ ...options, json: false })).toBe(0);
  expect(log.mock.calls[0]![0]).toContain('media/shot.png');
  expect(log.mock.calls[0]![0]).not.toContain('Exact recipe');
  log.mockClear();
  expect(await runMediaCommand({ ...options, json: true })).toBe(0);
  expect(JSON.parse(log.mock.calls[0]![0])).toEqual(report);
});

it('refuses --dry-run instead of ignoring it and writing', async () => {
  const log = vi.fn();
  const options = { input: ['import'], flags: { dryRun: true }, json: true, io: { stdout: { log }, stderr: { error: vi.fn() } } };
  await expect(runMediaCommand(options)).rejects.toMatchObject({ code: 'CLI_MEDIA_IMPORT_DRY_RUN_UNSUPPORTED' });
  expect(log).not.toHaveBeenCalled();
});
