import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ShotPlanStaging } from '../../client/shot-plan-staging/types.js';
import { createProjectDataService } from '../project-data-service.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Previs staging', () => {
  let service = createProjectDataService();
  let project: { homeDir: string; projectName: string };
  let root: string;
  let ids: { narrator: string; mehmed: string; location: string; prop: string; sceneId: string };

  beforeEach(async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-staging-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    service = createProjectDataService();
    const created = await createSampleMovieProject({ projectData: service, homeDir });
    root = created!.projectPath;
    await fs.mkdir(path.join(root, 'tmp'), { recursive: true });
    project = { homeDir, projectName: 'constantinople' };
    const prop = await service.applyPropOperations({
      homeDir,
      document: { kind: 'propOperations', operations: [{ operation: 'prop.add', prop: { key: 'siege-map', handle: 'siege-map', name: 'Siege map' } }] },
    });
    const cast = await service.listCastMembers({ homeDir });
    const screenplay = await service.readScreenplayStructure(project);
    ids = {
      narrator: cast.find((member) => member.handle === 'narrator')!.id,
      mehmed: cast.find((member) => member.handle === 'mehmed-ii')!.id,
      location: (await service.listLocations({ homeDir }))[0]!.id,
      prop: prop.generatedIds![0]!.id,
      sceneId: screenplay.screenplay.scenes[0]!.id,
    };
  });

  async function writeSharedDocuments() {
    await service.writeCastStandIn({ ...project, castMemberId: ids.narrator, expectedVersion: null, standIn: { height: 1.8, color: '#DCA637', details: ['beard'] } });
    await service.writeCastStandIn({ ...project, castMemberId: ids.mehmed, expectedVersion: null, standIn: { height: 1.75, color: '#8572BA', details: ['crown'] } });
    await service.writePropStandIn({ ...project, propId: ids.prop, expectedVersion: null, standIn: { blocks: [{ shape: 'box', position: [0, 0.02, 0], size: [1, 0.04, 0.7], color: '#C8B48A' }] } });
    await service.writeLocationSetLayout({ ...project, locationId: ids.location, expectedVersion: null, layout: { objects: [
      { key: 'floor', label: 'Floor', blocks: [{ shape: 'box', position: [0, -0.1, 0], size: [8, 0.2, 8], color: '#78786E' }] },
      { key: 'table', label: 'Map table', blocks: [{ shape: 'box', position: [0, 0.9, 0], size: [2, 0.1, 1], color: '#67503A' }] },
    ] } });
  }

  async function createPlan(title = 'Map table staging') {
    return (await service.createShotPlan({ ...project, type: 'previs', sceneId: ids.sceneId, title, coverage: null, shots: [] })).shotPlan.id;
  }

  function stagingDocument(): ShotPlanStaging {
    return {
      frameRate: { numerator: 24, denominator: 1 },
      frameCount: 48,
      output: { width: 640, height: 360 },
      locationId: ids.location,
      cast: [
        { castMemberId: ids.narrator, marks: [
          { id: 'narrator-start', frame: 0, position: [-1, 0], facing: 90, body: 'stand', lookAt: { kind: 'prop', propId: ids.prop } },
          { id: 'narrator-points', frame: 12, arms: 'point', blendFrames: 6, cue: 'The narrator points at the map.' },
          { id: 'narrator-walks', frame: 36, position: [0, 1] },
        ] },
        { castMemberId: ids.mehmed, marks: [
          { id: 'mehmed-start', frame: 0, position: [1, 0], facing: -90, body: 'sit', lookAt: { kind: 'cast', castMemberId: ids.narrator } },
        ] },
      ],
      extras: [
        { key: 'guard', label: 'Guard', standIn: { height: 1.7, color: '#397DE3', details: ['helmet'] }, marks: [
          { id: 'guard-start', frame: 0, position: [3, -2], facing: 180 },
        ] },
      ],
      props: [{ propId: ids.prop, marks: [{ id: 'map-on-table', frame: 0, position: [0, 0.95, 0] }] }],
      dressing: [
        { key: 'lamp', label: 'Oil lamp', blocks: [{ shape: 'cylinder', position: [0, 0.15, 0], size: [0.2, 0.3, 0.2], color: '#B9994F' }], marks: [
          { id: 'lamp-place', frame: 0, position: [0.8, 0.95, 0.3] },
        ] },
      ],
      cameras: [
        { key: 'wide', label: 'Wide', lens: 32, placement: { kind: 'fixed', position: [0, 2, 6], aim: [0, 1, 0] }, marks: [
          { id: 'wide-push', frame: 24, position: [0, 1.8, 4], cue: 'The wide slowly pushes in.' },
        ] },
        { key: 'follow', label: 'Following', lens: 35, placement: {
          kind: 'follow', subjects: [{ kind: 'cast', castMemberId: ids.narrator }], heading: 0, distance: 5, height: 2, aimHeight: 1, lookAhead: 0.5,
        }, marks: [] },
      ],
      cuts: [{ id: 'open', frame: 0, camera: 'wide' }, { id: 'follow-walk', frame: 30, camera: 'follow', label: 'Follow the walk' }],
      dialogue: [{ id: 'line-1', speaker: { kind: 'cast', castMemberId: ids.mehmed }, startFrame: 6, endFrame: 30, text: 'Show me the walls.' }],
      description: '## Blocking\n\nThe narrator points, then walks.\n',
    };
  }

  it('versions stand-ins and set layouts and refuses stale writes', async () => {
    const first = await service.writeCastStandIn({ ...project, castMemberId: ids.narrator, expectedVersion: null, standIn: { height: 1.8, color: '#DCA637', details: [] } });
    expect(first).toMatchObject({ version: 1, standIn: { height: 1.8 }, resourceKeys: [`surface:castMember:${ids.narrator}`] });
    await expect(service.writeCastStandIn({ ...project, castMemberId: ids.narrator, expectedVersion: null, standIn: { height: 1.7, color: '#DCA637', details: [] } }))
      .rejects.toMatchObject({ code: 'CORE_STAND_IN_VERSION_CONFLICT' });
    expect((await service.writeCastStandIn({ ...project, castMemberId: ids.narrator, expectedVersion: 1, standIn: { height: 1.7, color: '#DCA637', details: [] } })).version).toBe(2);
    await expect(service.writeCastStandIn({ ...project, castMemberId: ids.narrator, expectedVersion: 2, standIn: { height: 9, color: 'gold', details: [] } as never }))
      .rejects.toMatchObject({ code: 'CORE_STAND_IN_INVALID', issues: expect.arrayContaining([expect.objectContaining({ location: expect.objectContaining({ path: ['height'] }) })]) });
    await expect(service.writeLocationSetLayout({ ...project, locationId: ids.location, expectedVersion: null, layout: { objects: [
      { key: 'wall', label: 'Wall', blocks: [{ shape: 'box', position: [0, 1, 0], size: [1, 2, 1], color: '#999999' }] },
      { key: 'wall', label: 'Wall again', blocks: [{ shape: 'box', position: [0, 1, 0], size: [1, 2, 1], color: '#999999' }] },
    ] } })).rejects.toMatchObject({ code: 'CORE_SET_LAYOUT_INVALID' });
    expect((await service.readLocationSetLayout({ ...project, locationId: ids.location })).version).toBeNull();
  });

  it('writes a staging, resolves its shared documents and lists the plan as staged', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const empty = await service.readShotPlanStaging({ ...project, shotPlanId });
    expect(empty).toMatchObject({ staging: null, resolvedHash: null, nextRevisionNumber: 1 });
    const report = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: stagingDocument() });
    expect(report.staging).toMatchObject({
      version: 1,
      location: { locationId: ids.location, layout: { objects: [{ key: 'floor' }, { key: 'table' }] } },
      castStandIns: [{ castMemberId: ids.narrator, standIn: { color: '#DCA637' } }, { castMemberId: ids.mehmed }],
      propStandIns: [{ propId: ids.prop, name: 'Siege map' }],
    });
    expect(report.resolvedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(report.resourceKeys).toEqual(expect.arrayContaining([`surface:shotPlan:${shotPlanId}:staging`, `surface:location:${ids.location}`]));
    await expect(service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: stagingDocument() }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_VERSION_CONFLICT' });
    const plans = await service.listSceneShotPlans({ ...project, sceneId: ids.sceneId });
    expect(plans.shotPlans.find((entry) => entry.shotPlan.id === shotPlanId)?.hasStaging).toBe(true);
  });

  it('reports every structural issue at once and writes nothing', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const staging = stagingDocument();
    staging.cuts = [{ id: 'late', frame: 4, camera: 'missing' }];
    staging.cast[0]!.marks.push({ id: 'narrator-start', frame: 60 });
    staging.cast[1]!.marks[0] = { id: 'mehmed-start', frame: 0, lookAt: { kind: 'extra', key: 'nobody' } };
    staging.cameras[1]!.marks = [{ id: 'follow-mark', frame: 1, lens: 50 }];
    const error = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'CORE_STAGING_INVALID' });
    const codes = (error as { issues: Array<{ code: string }> }).issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining([
      'CORE_STAGING_KEY_DUPLICATE', 'CORE_STAGING_FRAME_RANGE', 'CORE_STAGING_CUTS_INVALID', 'CORE_STAGING_REFERENCE_MISSING', 'CORE_STAGING_INVALID',
    ]));
    expect((await service.readShotPlanStaging({ ...project, shotPlanId })).staging).toBeNull();
  });

  it('refuses missing stand-ins and image cards that do not belong to the plan', async () => {
    const shotPlanId = await createPlan();
    const missing = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: stagingDocument() }).catch((caught: unknown) => caught);
    expect((missing as { issues: Array<{ message: string }> }).issues.map((issue) => issue.message)).toEqual(expect.arrayContaining([
      expect.stringContaining('has no stand-in yet'),
      expect.stringContaining('has no set layout yet'),
    ]));
    await writeSharedDocuments();
    const other = await createPlan('Other plan');
    await service.writeShotPlanStaging({ ...project, shotPlanId: other, expectedVersion: null, staging: stagingDocument() });
    await fs.writeFile(path.join(root, 'tmp', 'drawing.png'), Buffer.from(PNG_1X1, 'base64'));
    const image = await service.importShotPlanReference({ ...project, shotPlanId: other, title: 'Drawing', sourceProjectRelativePath: 'tmp/drawing.png', mediaKind: 'image' });
    const staging = stagingDocument();
    staging.dressing.push({ key: 'drawing', label: 'Drawing', imageCard: { assetFileId: image.assetFile.id, size: [1, 0.7], unrollFrom: 'south' }, marks: [
      { id: 'drawing-rolled', frame: 0, position: [0, 0.96, 0], unroll: 0 },
      { id: 'drawing-open', frame: 12, unroll: 1 },
    ] });
    await expect(service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_INVALID', issues: [expect.objectContaining({ code: 'CORE_STAGING_REFERENCE_KIND' })] });
    expect((await service.writeShotPlanStaging({ ...project, shotPlanId: other, expectedVersion: 1, staging })).staging?.assetFiles)
      .toEqual([expect.objectContaining({ assetFileId: image.assetFile.id, mediaKind: 'image' })]);
  });

  it('keeps staging plans and script plans apart', async () => {
    await writeSharedDocuments();
    const scripted = await createPlan('Scripted');
    const sourceDirectory = (await service.readShotPlanPrevis({ ...project, shotPlanId: scripted })).sourceDirectory;
    await fs.mkdir(path.join(root, sourceDirectory), { recursive: true });
    await fs.writeFile(path.join(root, sourceDirectory, 'build_previs.py'), '# source');
    await fs.writeFile(path.join(root, 'tmp', 'render.mp4'), 'video fixture');
    await service.registerShotPlanPrevis({ ...project, shotPlanId: scripted, sourceDirectory, renderPath: 'tmp/render.mp4' });
    await expect(service.writeShotPlanStaging({ ...project, shotPlanId: scripted, expectedVersion: null, staging: stagingDocument() }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_PLAN_HAS_SCRIPT_REVISIONS' });
    const staged = await createPlan('Staged');
    await service.writeShotPlanStaging({ ...project, shotPlanId: staged, expectedVersion: null, staging: stagingDocument() });
    await expect(service.registerShotPlanPrevis({ ...project, shotPlanId: staged, sourceDirectory, renderPath: 'tmp/render.mp4' }))
      .rejects.toMatchObject({ code: 'CORE_PREVIS_STAGING_PLAN' });
  });

  it('records a matching video as the next Previs revision with its snapshot and timeline', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const written = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: stagingDocument() });
    await expect(service.recordShotPlanStaging({ ...project, shotPlanId, resolvedHash: 'stale', cutVideo: fakeMp4({ width: 640, height: 360, frames: 48 }), coverageVideos: [] }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_STALE' });
    await expect(service.recordShotPlanStaging({ ...project, shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4({ width: 640, height: 360, frames: 47 }), coverageVideos: [] }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_INVALID' });
    const recorded = await service.recordShotPlanStaging({ ...project, shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4({ width: 640, height: 360, frames: 48 }), coverageVideos: [] });
    expect(recorded).toMatchObject({ revision: { number: 1, coverageVideos: [] }, segmentCount: 2, cueCount: 3 });
    const previs = await service.readShotPlanPrevis({ ...project, shotPlanId });
    expect(previs.revisions[0]).toMatchObject({
      number: 1,
      description: '## Blocking\n\nThe narrator points, then walks.\n',
      playback: {
        frameCount: 48,
        segments: [{ id: 'open', startFrame: 0, label: 'Wide' }, { id: 'follow-walk', startFrame: 30, label: 'Follow the walk' }],
        subjects: [{ label: 'Narrator', color: '#DCA637' }, { label: 'Mehmed II', color: '#8572BA' }, { key: 'guard', label: 'Guard' }],
        cues: [
          { id: 'line-1', kind: 'dialogue', startFrame: 6, endFrame: 30, text: 'Show me the walls.' },
          { id: 'narrator-points', kind: 'action', startFrame: 12, text: 'The narrator points at the map.' },
          { id: 'wide-push', kind: 'camera', startFrame: 24, text: 'The wide slowly pushes in.' },
        ],
      },
    });
    const snapshot = JSON.parse(await fs.readFile(path.join(root, recorded.revision.sourceDirectory, 'staging.json'), 'utf8'));
    expect(snapshot).toMatchObject({ version: 1, location: { name: "Mehmed's council chamber" } });
    expect((await fs.readdir(path.join(root, 'tmp', 'staging-recordings'))).length).toBe(0);
    expect((await service.readShotPlanStaging({ ...project, shotPlanId })).nextRevisionNumber).toBe(2);
  });

  it('H1: reads the recording a recorder page saved since it was handed out, as the recording answered it', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const written = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: stagingDocument() });
    const since = new Date().toISOString();
    expect(await service.readShotPlanStagingRecordingReport({ ...project, shotPlanId, since })).toBeNull();

    const recorded = await service.recordShotPlanStaging({ ...project, shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4({ width: 640, height: 360, frames: 48 }), coverageVideos: [] });

    expect(await service.readShotPlanStagingRecordingReport({ ...project, shotPlanId, since })).toEqual(recorded);
    expect(await service.readShotPlanStagingRecordingReport({ ...project, shotPlanId, since: new Date(Date.now() + 60_000).toISOString() })).toBeNull();
    await expect(service.readShotPlanStagingRecordingReport({ ...project, shotPlanId, since: 'yesterday' }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_SINCE_INVALID' });
  });

  it('reports every coverage issue at once and writes nothing', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const staging = { ...stagingDocument(), coverage: [
      { id: 'wide-tail', camera: 'wide', startFrame: 30, endFrame: 48 },
      { id: 'wide-overlap', camera: 'wide', startFrame: 40, endFrame: 44 },
      { id: 'ghost', camera: 'crane', startFrame: 0, endFrame: 10 },
      { id: 'too-long', camera: 'follow', startFrame: 10, endFrame: 60 },
      { id: 'wide-tail', camera: 'follow', startFrame: 0, endFrame: 4 },
    ] };
    const error = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'CORE_STAGING_INVALID' });
    const codes = (error as { issues: Array<{ code: string; location?: { path: string[] } }> }).issues.map((issue) => [issue.code, issue.location?.path.join('.')]);
    expect(codes).toEqual(expect.arrayContaining([
      ['CORE_STAGING_COVERAGE_INVALID', 'coverage.1'],
      ['CORE_STAGING_COVERAGE_INVALID', 'coverage.2.camera'],
      ['CORE_STAGING_FRAME_RANGE', 'coverage.3.endFrame'],
      ['CORE_STAGING_KEY_DUPLICATE', 'coverage.4.id'],
    ]));
    expect((await service.readShotPlanStaging({ ...project, shotPlanId })).staging).toBeNull();
  });

  it('records the cut and one video per run with extra coverage in one revision', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const staging = { ...stagingDocument(), coverage: [
      { id: 'wide-tail', camera: 'wide', startFrame: 30, endFrame: 48 },
      { id: 'follow-early', camera: 'follow', startFrame: 10, endFrame: 20 },
    ] };
    const written = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging });
    const record = (coverageVideos: Array<{ camera: string; startFrame: number; endFrame: number; frames: number }>) => service.recordShotPlanStaging({
      ...project, shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4({ width: 640, height: 360, frames: 48 }),
      coverageVideos: coverageVideos.map(({ frames, ...span }) => ({ ...span, video: fakeMp4({ width: 640, height: 360, frames }) })),
    });
    const missing = await record([{ camera: 'wide', startFrame: 0, endFrame: 48, frames: 48 }, { camera: 'follow', startFrame: 30, endFrame: 48, frames: 18 }]).catch((caught: unknown) => caught);
    expect(missing).toMatchObject({ code: 'CORE_STAGING_RECORDING_COVERAGE_MISMATCH' });
    expect((missing as { issues: unknown[] }).issues).toHaveLength(2);
    await expect(record([{ camera: 'wide', startFrame: 0, endFrame: 48, frames: 48 }, { camera: 'follow', startFrame: 10, endFrame: 20, frames: 9 }]))
      .rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_INVALID', issues: [{ location: { path: ['coverageVideos', '1', 'frameCount'] } }] });
    expect((await service.readShotPlanPrevis({ ...project, shotPlanId })).revisions).toHaveLength(0);

    const recorded = await record([{ camera: 'wide', startFrame: 0, endFrame: 48, frames: 48 }, { camera: 'follow', startFrame: 10, endFrame: 20, frames: 10 }]);
    expect(recorded.revision.coverageVideos).toMatchObject([
      { cameraKey: 'wide', cameraLabel: 'Wide', startFrame: 0, endFrame: 48 },
      { cameraKey: 'follow', cameraLabel: 'Following', startFrame: 10, endFrame: 20 },
    ]);
    const [revision] = (await service.readShotPlanPrevis({ ...project, shotPlanId })).revisions;
    expect(revision!.coverageVideos.map((coverage) => [coverage.cameraLabel, coverage.video?.title])).toEqual([
      ['Wide', 'Previs revision 1 · Wide 0.0–2.0 s'],
      ['Following', 'Previs revision 1 · Following 0.4–0.8 s'],
    ]);

    const following = revision!.coverageVideos[1]!.id;
    const clips = await service.createShotPlanClip({ ...project, shotPlanId, previsRevisionId: revision!.id, coverageVideoId: following });
    expect(clips.clips).toMatchObject([{ number: 1, coverageVideoId: following }]);
    await expect(service.createShotPlanClip({ ...project, shotPlanId, previsRevisionId: revision!.id, coverageVideoId: 'previs_coverage_missing' }))
      .rejects.toMatchObject({ code: 'CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID' });

    const selection = { type: 'scene' as const, id: ids.sceneId, sceneTab: 'shotPlans' as const, shotPlanId, shotPlanTab: 'previs' as const, previsRevisionId: revision!.id };
    await expect(service.readStudioSelectionContext({ ...project, selection: { ...selection, previsCoverageVideoId: following } }))
      .resolves.toMatchObject({ valid: true, context: { previsVideo: { revisionNumber: 1, coverageVideoId: following, name: 'Revision 1 · Following 0.4–0.8 s' } } });
    await expect(service.readStudioSelectionContext({ ...project, selection }))
      .resolves.toMatchObject({ valid: true, context: { previsVideo: { coverageVideoId: null, name: 'Revision 1 · Edit' } } });
    await expect(service.readStudioSelectionContext({ ...project, selection: { ...selection, previsCoverageVideoId: 'previs_coverage_missing' } }))
      .resolves.toMatchObject({ valid: false, reason: 'selectionNotFound' });
  });

  it('records a full-length camera as one video of the whole staging', async () => {
    await writeSharedDocuments();
    const shotPlanId = await createPlan();
    const base = stagingDocument();
    const withFollow = (follow: object): ShotPlanStaging => ({ ...base, cameras: [base.cameras[0]!, { ...base.cameras[1]!, ...follow }] } as ShotPlanStaging);
    const invalid = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging: withFollow({ fullLength: 'yes' }) })
      .catch((caught: unknown) => caught);
    expect(invalid).toMatchObject({ code: 'CORE_STAGING_INVALID' });

    const staging = { ...withFollow({ fullLength: true }), coverage: [{ id: 'follow-early', camera: 'follow', startFrame: 10, endFrame: 20 }] };
    const written = await service.writeShotPlanStaging({ ...project, shotPlanId, expectedVersion: null, staging });
    const record = (span: { startFrame: number; endFrame: number }) => service.recordShotPlanStaging({
      ...project, shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4({ width: 640, height: 360, frames: 48 }),
      coverageVideos: [{ camera: 'follow', ...span, video: fakeMp4({ width: 640, height: 360, frames: span.endFrame - span.startFrame }) }],
    });
    await expect(record({ startFrame: 10, endFrame: 20 })).rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_COVERAGE_MISMATCH' });
    expect((await service.readShotPlanPrevis({ ...project, shotPlanId })).revisions).toHaveLength(0);

    const recorded = await record({ startFrame: 0, endFrame: 48 });
    expect(recorded.revision.coverageVideos).toMatchObject([{ cameraKey: 'follow', cameraLabel: 'Following', startFrame: 0, endFrame: 48 }]);
  });
});

/** A minimal MP4 with one video track: only the boxes the recording check reads. */
function fakeMp4(input: { width: number; height: number; frames: number }): Uint8Array {
  const u32 = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const box = (type: string, ...payloads: Buffer[]) => {
    const payload = Buffer.concat(payloads);
    return Buffer.concat([u32(payload.length + 8), Buffer.from(type, 'ascii'), payload]);
  };
  const tkhd = box('tkhd', Buffer.alloc(76), u32(input.width * 65536), u32(input.height * 65536));
  const mdhd = box('mdhd', Buffer.alloc(12), u32(24), u32(input.frames), Buffer.alloc(4));
  const hdlr = box('hdlr', Buffer.alloc(8), Buffer.from('vide', 'ascii'), Buffer.alloc(13));
  const stbl = box('stbl', box('stts', Buffer.alloc(4), u32(1), u32(input.frames), u32(1)), box('stsz', Buffer.alloc(8), u32(input.frames)));
  const moov = box('moov', box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', stbl))));
  return new Uint8Array(Buffer.concat([box('ftyp', Buffer.from('isom', 'ascii'), u32(512)), moov]));
}
