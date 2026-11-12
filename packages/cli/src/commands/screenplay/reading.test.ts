import { describe, expect, it, vi } from 'vitest';
import type { ProjectDataService } from '@gorenku/studio-core/server';
import { runScreenplayReadingCommand } from './reading.js';

function service(): ProjectDataService {
  return {
    resolveStudioProjectRef: vi.fn().mockResolvedValue({ id: 'project_1', name: 'film', storageRoot: '/tmp/movies' }),
    readScreenplayText: vi.fn().mockResolvedValue({ text: '1. EXT. HARBOR - DAWN' }),
    readScreenplayStructure: vi.fn().mockResolvedValue({ screenplay: { scenes: [] }, orderedSceneIds: [] }),
  } as unknown as ProjectDataService;
}

async function run(flags: Record<string, unknown>, json: boolean, projectData = service()) {
  const output: string[] = [];
  await runScreenplayReadingCommand({
    input: ['show'],
    flags: { project: 'film', ...flags },
    json,
    io: { stdout: { log: (message: string) => output.push(message) }, stderr: { error: vi.fn() } },
    homeDir: '/tmp/renku-home',
    service: projectData,
  });
  return { projectData, output };
}

describe('screenplay show --text', () => {
  it('I1: prints Core\'s text, or {text} with --json, passing the selection through unchanged', async () => {
    const plain = await run({ text: true, scenes: '12-20', character: 'MARA', outline: true }, false);
    expect(plain.output).toEqual(['1. EXT. HARBOR - DAWN']);
    expect(plain.projectData.readScreenplayText).toHaveBeenCalledExactlyOnceWith({
      homeDir: '/tmp/renku-home', projectName: 'film', scenes: '12-20', character: 'MARA', outline: true,
    });
    const json = await run({ text: true }, true);
    expect(JSON.parse(json.output[0]!)).toEqual({ text: '1. EXT. HARBOR - DAWN' });
  });

  it('refuses a text selection without --text', async () => {
    for (const flags of [{ scenes: '1-2' }, { character: 'MARA' }, { outline: true }]) {
      await expect(run(flags, true), JSON.stringify(flags)).rejects.toMatchObject({ code: 'CLI_SCREENPLAY_TEXT_FLAGS_INVALID' });
    }
  });
});
