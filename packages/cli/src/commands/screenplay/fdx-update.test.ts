import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createDeterministicIdGenerator,
  createProjectDataService,
} from '@gorenku/studio-core/server';
import { appendStudioResourceChangedEvent } from '../studio-resource-event-command.js';
import { runScreenplayFdxUpdateCommand } from './fdx-update.js';

vi.mock('../studio-resource-event-command.js', () => ({
  appendStudioResourceChangedEvent: vi.fn(async () => undefined),
}));
import type { ScreenplayCommandContext } from './index.js';

const fdx = (speech: string) => '<FinalDraft DocumentType="Script"><Content>'
  + '<Paragraph Type="Scene Heading"><Text>INT. HARBOR - DAY</Text></Paragraph>'
  + `<Paragraph Type="Character"><Text>ADA</Text></Paragraph><Paragraph Type="Dialogue"><Text>${speech}</Text></Paragraph>`
  + '</Content></FinalDraft>';

async function fdxProject() {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cli-fdx-update-'));
  const storageRoot = path.join(homeDir, 'projects');
  const configDir = path.join(homeDir, '.config', 'renku');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(path.join(configDir, 'config.yaml'), `version: 0.1.0\nstorageRoot: ${storageRoot}\n`, 'utf8');
  const service = createProjectDataService();
  await service.createMovieProject({ projectName: 'harbor-film', title: 'Harbor Film', homeDir, idGenerator: createDeterministicIdGenerator() });
  const imported = path.join(homeDir, 'imported.fdx');
  await fs.writeFile(imported, fdx('Wait.'));
  await service.importFdxScreenplay({ projectName: 'harbor-film', homeDir, sourcePath: imported });
  return { homeDir, service, exportPath: path.join(storageRoot, 'harbor-film', 'screenplay', 'edit', 'script.fdx') };
}

function context(input: { homeDir: string; service: ScreenplayCommandContext['service']; args: string[]; source?: string; json: boolean; output: string[] }): ScreenplayCommandContext {
  return {
    input: input.args,
    flags: { project: 'harbor-film', source: input.source },
    json: input.json,
    io: { stdout: { log: (message: string) => input.output.push(message) }, stderr: { error: vi.fn() } },
    homeDir: input.homeDir,
    service: input.service,
  } as ScreenplayCommandContext;
}

describe('screenplay fdx update command', () => {
  it('I5: puts the updated FDX in place and tells the agent the person reviews it in Studio', async () => {
    const { homeDir, service, exportPath } = await fdxProject();
    const edited = path.join(homeDir, 'edited.fdx');
    await fs.writeFile(edited, fdx('Wait!'));
    const before = await service.readScreenplayStructure({ projectName: 'harbor-film', homeDir });
    const output: string[] = [];

    await expect(runScreenplayFdxUpdateCommand(context({ homeDir, service, args: ['fdx', 'update'], source: edited, json: true, output }))).resolves.toBe(0);

    expect(JSON.parse(output[0]!)).toMatchObject({
      exportPath: 'screenplay/edit/script.fdx',
      state: 'pending',
      nextStep: expect.stringContaining('reviews and applies the update in Studio'),
    });
    expect(await fs.readFile(exportPath, 'utf8')).toBe(fdx('Wait!'));
    expect(await service.readFdxUpdateStatus({ projectName: 'harbor-film', homeDir })).toMatchObject({ state: 'pending' });
    expect(await service.readScreenplayStructure({ projectName: 'harbor-film', homeDir })).toEqual(before);
    expect(appendStudioResourceChangedEvent).toHaveBeenCalledWith(expect.objectContaining({
      command: 'screenplay fdx update',
      report: expect.objectContaining({ resourceKeys: ['screenplay:fdx-export'] }),
    }));
  });

  it('says there is nothing to review when the export is the accepted screenplay', async () => {
    const { homeDir, service } = await fdxProject();
    const same = path.join(homeDir, 'same.fdx');
    await fs.writeFile(same, fdx('Wait.'));
    const output: string[] = [];

    await runScreenplayFdxUpdateCommand(context({ homeDir, service, args: ['fdx', 'update'], source: same, json: false, output }));

    expect(output).toEqual([
      'Placed the FDX export at screenplay/edit/script.fdx',
      expect.stringMatching(/^SHA-256: [0-9a-f]{64}$/),
      'This export holds the accepted screenplay already; there is nothing to review.',
    ]);
  });

  it('requires --source and refuses other fdx commands', async () => {
    const { homeDir, service } = await fdxProject();

    await expect(runScreenplayFdxUpdateCommand(context({ homeDir, service, args: ['fdx', 'update'], json: true, output: [] })))
      .rejects.toMatchObject({ code: 'CLI090' });
    await expect(runScreenplayFdxUpdateCommand(context({ homeDir, service, args: ['fdx', 'apply'], source: 'x.fdx', json: true, output: [] })))
      .rejects.toMatchObject({ code: 'CLI081' });
  });
});
