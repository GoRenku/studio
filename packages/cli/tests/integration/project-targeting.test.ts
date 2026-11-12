import { closeCurrentProject, readCurrentProject } from '@gorenku/studio-core/server/project-selection';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { runRenkuCli } from '../../src/cli.js';

const TARGET = 'target-film';
const CURRENT = 'current-film';

describe('renku --project targeting', () => {
  let homeDir: string;
  let stdout: string[];
  let stderr: string[];

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cli-targeting-test-'));
    stdout = [];
    stderr = [];
    expect(await renku(['init', path.join(homeDir, 'movies')])).toBe(0);
    expect(await renku(['create', TARGET, '--title', 'Target Film'])).toBe(0);
    expect(await renku(['create', CURRENT, '--title', 'Current Film'])).toBe(0);
    await expect(readCurrentProject({ homeDir })).resolves.toMatchObject({ projectName: CURRENT });
  });

  async function renku(args: string[]): Promise<number> {
    stdout = [];
    stderr = [];
    return await runRenkuCli(args, { homeDir, io: captureIo(stdout, stderr) });
  }

  async function renkuJson(args: string[]): Promise<Record<string, unknown>> {
    const exitCode = await renku([...args, '--json']);
    expect(stderr.join('\n')).toBe('');
    expect(exitCode).toBe(0);
    return JSON.parse(stdout.join('\n')) as Record<string, unknown>;
  }

  async function writeDocument(name: string, document: unknown): Promise<string> {
    const filePath = path.join(homeDir, name);
    await fs.writeFile(filePath, JSON.stringify(document), 'utf8');
    return filePath;
  }

  it('A8: cast, location, prop and production-design write to --project while another project is current', async () => {
    const cast = await renkuJson(['cast', 'apply', '--project', TARGET, '--file', await writeDocument('cast.json', {
      kind: 'castOperations',
      operations: [{ operation: 'castMember.add', castMember: { key: 'envoy', handle: 'envoy', name: 'Envoy' } }],
    })]);
    expect(cast).toMatchObject({ project: { projectName: TARGET } });
    const castMemberId = generatedId(cast, 'envoy');

    const location = await renkuJson(['location', 'apply', '--project', TARGET, '--file', await writeDocument('location.json', {
      kind: 'locationOperations',
      operations: [{ operation: 'location.add', location: { key: 'harbor', handle: 'harbor', name: 'Harbor' } }],
    })]);
    expect(location).toMatchObject({ project: { projectName: TARGET } });
    const locationId = generatedId(location, 'harbor');

    const prop = await renkuJson(['prop', 'apply', '--project', TARGET, '--file', await writeDocument('prop.json', {
      kind: 'propOperations',
      operations: [{ operation: 'prop.add', prop: { key: 'lantern', handle: 'lantern', name: 'Lantern' } }],
    })]);
    expect(prop).toMatchObject({ project: { projectName: TARGET } });
    const propId = generatedId(prop, 'lantern');

    await expect(renkuJson(['cast', 'design', 'write', '--project', TARGET, '--file',
      await writeDocument('cast-design.json', castDesign(castMemberId))]))
      .resolves.toMatchObject({ project: { projectName: TARGET }, designId: expect.any(String) });
    await expect(renkuJson(['production-design', 'location', 'write', '--project', TARGET, '--file',
      await writeDocument('location-design.json', locationDesign(locationId))]))
      .resolves.toMatchObject({ project: { projectName: TARGET }, designId: expect.any(String) });
    await expect(renkuJson(['production-design', 'prop', 'write', '--project', TARGET, '--file',
      await writeDocument('prop-design.json', propDesign(propId))]))
      .resolves.toMatchObject({ project: { projectName: TARGET }, designId: expect.any(String) });

    await expect(renkuJson(['production-design', 'location', 'show', '--project', TARGET, '--location', locationId, '--active']))
      .resolves.toMatchObject({ design: { title: 'Harbor Production Design' } });
    await expect(renkuJson(['cast', 'list', '--project', TARGET])).resolves.toEqual([
      expect.objectContaining({ handle: 'envoy' }),
    ]);
    await expect(renkuJson(['cast', 'list'])).resolves.toEqual([]);
    await expect(renkuJson(['location', 'list'])).resolves.toEqual([]);
    await expect(renkuJson(['prop', 'list'])).resolves.toEqual([]);
    await expect(readCurrentProject({ homeDir })).resolves.toMatchObject({ projectName: CURRENT });
  });

  it('cast arc, screenplay analyze and director context read --project', async () => {
    await expect(renkuJson(['cast', 'arc', 'list', '--project', TARGET]))
      .resolves.toMatchObject({ project: { projectName: TARGET }, arcs: [] });
    await expect(renkuJson(['screenplay', 'analyze', 'list', '--project', TARGET]))
      .resolves.toMatchObject({ project: { projectName: TARGET } });
    await expect(renkuJson(['director', 'context', '--project', TARGET]))
      .resolves.toMatchObject({ project: { name: TARGET } });
    await expect(renkuJson(['director', 'context']))
      .resolves.toMatchObject({ project: { name: CURRENT } });
  });

  it('A9: info uses the current project when no Studio tab is open', async () => {
    await expect(renkuJson(['info', 'show'])).resolves.toMatchObject({
      project: { projectName: CURRENT, title: 'Current Film' },
    });
    await expect(renkuJson(['info', 'set', '--logline', 'A current logline.'])).resolves.toMatchObject({
      project: { projectName: CURRENT, logline: 'A current logline.' },
    });
    await expect(renkuJson(['info', 'show', '--project', TARGET])).resolves.toMatchObject({
      project: { projectName: TARGET, title: 'Target Film' },
    });
  });

  it('info without --project and without a current project fails with the current-project error', async () => {
    await closeCurrentProject({ homeDir });
    expect(await renku(['info', 'show', '--json'])).toBe(1);
    expect(stderr.join('\n')).toContain('PROJECT_DATA202');
  });
});

function generatedId(report: Record<string, unknown>, key: string): string {
  const generatedIds = report.generatedIds as Array<{ key: string; id: string }>;
  return generatedIds.find((entry) => entry.key === key)!.id;
}

function castDesign(castMemberId: string) {
  return {
    kind: 'castDesign',
    castMemberId,
    title: 'Envoy Casting Direction',
    design: {
      interpretation: { roleUnderstanding: 'A careful messenger.', audienceRead: ['wary'], contradictions: ['Polite but pressing'] },
      appearance: { ageRead: 'forties', posture: 'upright', movement: 'measured' },
      performance: {
        behavioralPressure: ['Weighs each word'],
        stillness: ['Waits for answers'],
        gesture: ['Open palms'],
        statusShifts: ['Guest becomes witness'],
        sceneEnergy: ['Tense'],
      },
      costume: { baseWardrobeLogic: ['Travel-worn formal layers'] },
      voiceCasting: { voiceIdentity: 'Low, deliberate voice' },
      continuity: { mustRemainConsistent: ['Measured movement'], canChange: ['Fatigue'] },
      generationGuidance: {
        characterSheetPositive: ['envoy portrait'],
        characterSheetNegative: ['modern clothing'],
        profilePositive: ['three-quarter portrait'],
        profileNegative: ['glamour lighting'],
      },
    },
  };
}

function locationDesign(locationId: string) {
  return {
    kind: 'locationDesign',
    locationId,
    title: 'Harbor Production Design',
    design: {
      spatialThesis: 'A working harbor under siege pressure.',
      architecture: ['Stone quay'],
      setDressing: ['Coiled ropes'],
      materialsAndSurfaces: ['Wet stone'],
      atmosphere: ['Sea mist'],
      recurringObjects: [{ name: 'chain boom', description: 'Iron chain across the harbor mouth.' }],
      continuity: ['Chain stays visible'],
      locationSheetGuidance: ['Show the quay and harbor mouth'],
      generationGuidance: ['Medieval harbor'],
    },
  };
}

function propDesign(propId: string) {
  return {
    kind: 'propDesign',
    propId,
    title: 'Lantern Prop Design',
    design: {
      designThesis: 'A small light carried through dark scenes.',
      formAndSilhouette: ['Pierced brass cylinder'],
      materialsAndSurfaces: ['Brass'],
      constructionAndFunction: ['Hinged door'],
      scaleAndHandling: ['Carried in one hand'],
      statesAndVariants: ['Lit', 'unlit'],
      continuity: ['Handle on the left'],
      propSheetGuidance: ['Show front and open door'],
      generationGuidance: ['Ottoman brass lantern'],
    },
  };
}

function captureIo(stdout: string[], stderr: string[]) {
  return {
    stdout: { log: (message: string) => stdout.push(message) },
    stderr: { error: (message: string) => stderr.push(message) },
  };
}
