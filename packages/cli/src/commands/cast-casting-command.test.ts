import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runCastCastingCommand, type CastCastingCommandFlags } from './cast-casting-command.js';

const projectData = vi.hoisted(() => ({
  setCastingCandidateStatus: vi.fn(),
  setCastingCandidateStatuses: vi.fn(),
  showCastLooks: vi.fn(),
  validateCastLooksPlan: vi.fn(),
  showCastWardrobe: vi.fn(),
  showCastingLook: vi.fn(),
  showCastingCostume: vi.fn(),
  createCastingRound: vi.fn(),
  createCastingRoundFromDefaults: vi.fn(),
}));

vi.mock('@gorenku/studio-core/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gorenku/studio-core/server')>()),
  createProjectDataService: () => projectData,
}));
vi.mock('./studio-resource-event-command.js', () => ({
  appendStudioResourceChangedEvent: vi.fn(),
}));

async function run(assetFile: string[]) {
  const output: string[] = [];
  await runCastCastingCommand({
    input: ['casting', 'candidate', 'status'],
    flags: { project: 'film', assetFile, status: 'hidden' },
    json: true,
    io: { stdout: { log: (message: string) => output.push(message) }, stderr: { error: vi.fn() } },
    homeDir: '/tmp/renku-home',
  });
  return JSON.parse(output[0]!) as unknown;
}

describe('cast casting candidate status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    projectData.setCastingCandidateStatus.mockResolvedValue({ candidate: { assetFileId: 'asset_a' } });
    projectData.setCastingCandidateStatuses.mockResolvedValue({ candidates: [{ assetFileId: 'asset_a' }, { assetFileId: 'asset_b' }] });
  });

  it('M2: one --asset-file answers with its candidate; several set every status in one Core write', async () => {
    expect(await run(['asset_a'])).toEqual({ candidate: { assetFileId: 'asset_a' } });
    expect(projectData.setCastingCandidateStatus).toHaveBeenCalledExactlyOnceWith({
      homeDir: '/tmp/renku-home', projectName: 'film', assetFileId: 'asset_a', status: 'hidden',
    });

    expect(await run(['asset_a', 'asset_b'])).toEqual({ candidates: [{ assetFileId: 'asset_a' }, { assetFileId: 'asset_b' }] });
    expect(projectData.setCastingCandidateStatuses).toHaveBeenCalledExactlyOnceWith({
      homeDir: '/tmp/renku-home', projectName: 'film', assetFileIds: ['asset_a', 'asset_b'], status: 'hidden',
    });
  });

  it('requires --asset-file', async () => {
    await expect(run([])).rejects.toMatchObject({ code: 'CLI090' });
  });
});

async function runCasting(input: string[], flags: CastCastingCommandFlags) {
  const output: string[] = [];
  await runCastCastingCommand({
    input,
    flags,
    json: true,
    io: { stdout: { log: (message: string) => output.push(message) }, stderr: { error: vi.fn() } },
    homeDir: '/tmp/renku-home',
  });
  return JSON.parse(output[0]!) as unknown;
}

describe('cast looks, wardrobe and casting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const command of Object.values(projectData)) {
      command.mockResolvedValue({ answered: true });
    }
  });

  it('A8: every cast casting command acts on --project', async () => {
    const file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'cast-casting-cli-')), 'document.json');
    await fs.writeFile(file, JSON.stringify({ kind: 'castLooksPlan' }));
    const project = { homeDir: '/tmp/renku-home', projectName: 'film' };

    await runCasting(['looks', 'show'], { project: 'film', cast: 'cast_a' });
    await runCasting(['looks', 'validate'], { project: 'film', file });
    await runCasting(['wardrobe', 'show'], { project: 'film', cast: 'cast_a' });
    await runCasting(['casting', 'show'], { project: 'film', look: 'look_a' });
    await runCasting(['casting', 'show'], { project: 'film', costume: 'costume_a' });
    await runCasting(['casting', 'round', 'create'], { project: 'film', file });

    expect(projectData.showCastLooks).toHaveBeenCalledWith({ ...project, castMemberId: 'cast_a' });
    expect(projectData.validateCastLooksPlan).toHaveBeenCalledWith({ ...project, document: { kind: 'castLooksPlan' }, filePath: file });
    expect(projectData.showCastWardrobe).toHaveBeenCalledWith({ ...project, castMemberId: 'cast_a' });
    expect(projectData.showCastingLook).toHaveBeenCalledWith({ ...project, lookId: 'look_a' });
    expect(projectData.showCastingCostume).toHaveBeenCalledWith({ ...project, costumeId: 'costume_a' });
    expect(projectData.createCastingRound).toHaveBeenCalledWith({ ...project, document: { kind: 'castLooksPlan' }, filePath: file });
  });

  it('F17: round create --look or --costume builds the round from the casting defaults with the shared estimator', async () => {
    expect(await runCasting(['casting', 'round', 'create'], { project: 'film', look: 'look_a' })).toEqual({ answered: true });
    await runCasting(['casting', 'round', 'create'], { costume: 'costume_a' });

    expect(projectData.createCastingRoundFromDefaults).toHaveBeenNthCalledWith(1, {
      homeDir: '/tmp/renku-home', projectName: 'film', subject: { kind: 'castLook', id: 'look_a' }, estimator: { estimate: expect.any(Function) },
    });
    expect(projectData.createCastingRoundFromDefaults).toHaveBeenNthCalledWith(2, expect.objectContaining({ subject: { kind: 'castCostume', id: 'costume_a' } }));
    expect(projectData.createCastingRound).not.toHaveBeenCalled();
  });

  it('round create takes exactly one of --file, --look and --costume', async () => {
    for (const flags of [{}, { look: 'look_a', costume: 'costume_a' }, { file: 'round.json', look: 'look_a' }]) {
      await expect(runCasting(['casting', 'round', 'create'], flags)).rejects.toMatchObject({ code: 'CLI174' });
    }
    expect(projectData.createCastingRound).not.toHaveBeenCalled();
    expect(projectData.createCastingRoundFromDefaults).not.toHaveBeenCalled();
  });
});
