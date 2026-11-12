import { and, desc, eq, gte } from 'drizzle-orm';
import type { PrevisPlayback } from '../../client/shot-plan-previs.js';
import type {
  ReadShotPlanStagingRecordingReportInput,
  ShotPlanStagingRecordingReport,
} from '../../client/shot-plan-staging/types.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { shotPlanPrevisRevisions } from '../schema/index.js';
import { writtenPrevisCoverageVideos } from '../shot-plan-previs/coverage-videos.js';
import { readPrevisDisplay } from '../shot-plan-previs/playback.js';
import type { WrittenPrevisRevision } from '../shot-plan-previs/revision-writer.js';
import { studioSceneShotPlansResourceKey, studioShotPlanStagingResourceKey } from '../studio-coordination/resource-keys.js';
import { requireStagingPrevisPlan } from './plan-rules.js';

/**
 * The answer for a recorded staging: the Previs revision it was saved as and
 * the size of its direction timeline.
 */
export function stagingRecordingReport(session: DatabaseSession, input: {
  shotPlanId: string;
  sceneId: string;
  revision: WrittenPrevisRevision;
  playback: PrevisPlayback;
}): ShotPlanStagingRecordingReport {
  const render = readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId: input.revision.assetFileId });
  return {
    project: readProjectReference(session),
    shotPlanId: input.shotPlanId,
    revision: { ...input.revision, renderPath: render?.projectRelativePath ?? '' },
    segmentCount: input.playback.segments.length,
    cueCount: input.playback.cues.length,
    resourceKeys: [studioShotPlanStagingResourceKey(input.shotPlanId), studioSceneShotPlansResourceKey(input.sceneId)],
  };
}

/**
 * The newest recording saved for a staging since `since`, as the recording
 * itself answered it; `null` while none has been saved. Every revision of a
 * staging plan is a recording of its staging, so the newest revision made
 * since then is the one. Used when the recorder page runs in the person's own
 * browser and saves through Studio, and the command waits for it.
 */
export async function readShotPlanStagingRecordingReport(
  input: ReadShotPlanStagingRecordingReportInput
): Promise<ShotPlanStagingRecordingReport | null> {
  const since = recordingSince(input.since);
  return withProject(input, ({ session, projectFolder }) => {
    const plan = requireStagingPrevisPlan(session, input.shotPlanId);
    const row = session.db.select().from(shotPlanPrevisRevisions)
      .where(and(eq(shotPlanPrevisRevisions.shotPlanId, input.shotPlanId), gte(shotPlanPrevisRevisions.createdAt, since)))
      .orderBy(desc(shotPlanPrevisRevisions.number))
      .get();
    if (!row) {
      return null;
    }
    const { playback } = readPrevisDisplay(session, projectFolder, row.sourceDirectory);
    if (!playback) {
      throw new ProjectDataError('CORE_STAGING_RECORDING_PLAYBACK_UNAVAILABLE', `Previs revision ${row.number} was saved, but its playback.json cannot be read.`, {
        suggestion: 'Record the staging again from the Staging tab in Studio.',
      });
    }
    const revision: WrittenPrevisRevision = {
      id: row.id,
      number: row.number,
      assetFileId: row.assetFileId,
      sourceDirectory: row.sourceDirectory,
      coverageVideos: writtenPrevisCoverageVideos(session, row.id),
    };
    return stagingRecordingReport(session, { shotPlanId: input.shotPlanId, sceneId: plan.sceneId, revision, playback });
  });
}

/** `since` as the stored timestamp form, so it compares with each revision's `createdAt`. */
function recordingSince(value: string): string {
  const time = Date.parse(value);
  if (Number.isNaN(time)) {
    throw new ProjectDataError('CORE_STAGING_RECORDING_SINCE_INVALID', `since must be a date and time, not "${value}".`, {
      suggestion: 'Pass the time the recorder page was handed out, as an ISO 8601 timestamp.',
    });
  }
  return new Date(time).toISOString();
}
