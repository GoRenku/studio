import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type {
  RecordShotPlanStagingInput,
  ShotPlanStaging,
  ShotPlanStagingRecordingReport,
} from '../../client/shot-plan-staging/types.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { joinProjectRelativePath, resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { hashFileSync } from '../project-asset-files/file-operations.js';
import { inspectPrevisSource } from '../project-asset-files/previs-sources.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { shotPlanPrevisRevisions } from '../schema/index.js';
import { writePrevisRevision, type WrittenPrevisRevision } from '../shot-plan-previs/revision-writer.js';
import { studioSceneShotPlansResourceKey, studioShotPlanStagingResourceKey } from '../studio-coordination/resource-keys.js';
import { readMp4VideoFacts } from './mp4-video-facts.js';
import { readShotPlanStagingRecord } from './persistence.js';
import { requireStagingPrevisPlan } from './plan-rules.js';
import { deriveStagingPlayback } from './playback-derivation.js';
import { resolvedStagingHash, resolveShotPlanStaging } from './resolution.js';

/**
 * Saves a rendered staging as the plan's next Previs revision. The revision
 * keeps the resolved staging, its description and the derived direction
 * timeline next to the video.
 */
export async function recordShotPlanStaging(input: RecordShotPlanStagingInput): Promise<ShotPlanStagingRecordingReport> {
  return withProject(input, ({ session, projectFolder }) => {
    const plan = requireStagingPrevisPlan(session, input.shotPlanId);
    const record = readShotPlanStagingRecord(session, input.shotPlanId);
    if (!record) {
      throw new ProjectDataError('CORE_STAGING_NOT_FOUND', 'This Previs plan has no staging to record.', {
        suggestion: 'Write a staging with `renku shot-plan staging write` first.',
      });
    }
    const resolved = resolveShotPlanStaging(session, record);
    if (resolvedStagingHash(resolved) !== input.resolvedHash) {
      throw new ProjectDataError('CORE_STAGING_RECORDING_STALE', 'The staging, its set or a stand-in changed while the video was recorded.', {
        suggestion: 'Reload the staging and record again.',
      });
    }
    assertRecordedVideo(input.video, resolved.staging);
    const playback = deriveStagingPlayback(resolved);
    const workDirectory = joinProjectRelativePath('tmp', 'staging-recordings', randomUUID());
    const sourceDirectory = joinProjectRelativePath(workDirectory, 'source');
    const renderPath = joinProjectRelativePath(workDirectory, 'render.mp4');
    const absoluteWorkDirectory = resolveProjectRelativePath(projectFolder, workDirectory);
    try {
      const absoluteSource = resolveProjectRelativePath(projectFolder, sourceDirectory);
      fs.mkdirSync(absoluteSource, { recursive: true });
      fs.writeFileSync(path.join(absoluteSource, 'staging.json'), `${JSON.stringify(resolved, null, 2)}\n`);
      fs.writeFileSync(path.join(absoluteSource, 'description.md'), resolved.staging.description);
      fs.writeFileSync(path.join(absoluteSource, 'playback.json'), `${JSON.stringify(playback, null, 2)}\n`);
      fs.writeFileSync(resolveProjectRelativePath(projectFolder, renderPath), input.video);
      const source = inspectPrevisSource(projectFolder, sourceDirectory);
      const renderHash = hashFileSync(resolveProjectRelativePath(projectFolder, renderPath));
      const revision = existingRevision(session, input.shotPlanId, source.hash, renderHash)
        ?? writePrevisRevision({ session, projectFolder, shotPlanId: input.shotPlanId, source, renderPath, renderHash });
      const render = readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId: revision.assetFileId });
      return {
        project: readProjectReference(session),
        shotPlanId: input.shotPlanId,
        revision: { ...revision, renderPath: render?.projectRelativePath ?? '' },
        segmentCount: playback.segments.length,
        cueCount: playback.cues.length,
        resourceKeys: [studioShotPlanStagingResourceKey(input.shotPlanId), studioSceneShotPlansResourceKey(plan.sceneId)],
      };
    } finally {
      fs.rmSync(absoluteWorkDirectory, { recursive: true, force: true });
    }
  });
}

function existingRevision(
  session: DatabaseSession,
  shotPlanId: string,
  sourceHash: string,
  renderHash: string
): WrittenPrevisRevision | null {
  const row = session.db.select().from(shotPlanPrevisRevisions).where(and(
    eq(shotPlanPrevisRevisions.shotPlanId, shotPlanId),
    eq(shotPlanPrevisRevisions.sourceHash, sourceHash),
    eq(shotPlanPrevisRevisions.renderHash, renderHash),
  )).get();
  return row ? { id: row.id, number: row.number, assetFileId: row.assetFileId, sourceDirectory: row.sourceDirectory } : null;
}

/** The video must be an MP4 with exactly the staging's frames, size and frame rate. */
function assertRecordedVideo(video: Uint8Array, staging: ShotPlanStaging): void {
  const facts = readMp4VideoFacts(video);
  const issue = (message: string, path: string[]) => createDiagnosticError('CORE_STAGING_RECORDING_INVALID', message, { path });
  if (!facts) {
    throw new ProjectDataError('CORE_STAGING_RECORDING_INVALID', 'The recording is not an MP4 video.', {
      issues: [issue('Expected an MP4 file with a video track.', ['video'])],
      suggestion: 'Record again from Studio or with `renku shot-plan staging record`.',
    });
  }
  const { frameRate, frameCount, output } = staging;
  const issues = [
    ...(facts.frameCount === frameCount ? [] : [issue(`Expected ${frameCount} frames; the video has ${facts.frameCount}.`, ['video', 'frameCount'])]),
    ...(facts.width === output.width && facts.height === output.height ? [] : [issue(
      `Expected ${output.width}×${output.height}; the video is ${facts.width}×${facts.height}.`, ['video', 'size'])]),
    ...(facts.frameDurations.every((duration) => duration * frameRate.numerator === facts.timescale * frameRate.denominator)
      ? []
      : [issue('Every frame must last exactly one staging frame.', ['video', 'frameRate'])]),
  ];
  if (issues.length > 0) {
    throw new ProjectDataError('CORE_STAGING_RECORDING_INVALID', 'The recording does not match the staging.', {
      issues,
      suggestion: 'Record again from Studio or with `renku shot-plan staging record`.',
    });
  }
}
