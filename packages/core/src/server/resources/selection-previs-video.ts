import { and, eq } from 'drizzle-orm';
import { formatPrevisVideoName, type PrevisVideoIdentity } from '../../client/previs-video-name.js';
import type { StudioSelection, StudioSelectionPrevisVideo } from '../../client/resources.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { shotPlanPrevisRevisions } from '../schema/shot-plan-previs.js';
import { readRevisionCoverageVideoRecord } from '../shot-plan-previs/coverage-videos.js';
import { readPrevisDisplay } from '../shot-plan-previs/playback.js';

/**
 * The previs video a scene selection points at, with the name the director
 * and the agent share. `undefined` when the selection names no revision;
 * `null` when the revision is not the plan's or the coverage video is not the
 * revision's.
 */
export async function readSelectionPrevisVideo(
  session: DatabaseSession,
  files: ProjectFileStore,
  selection: Extract<StudioSelection, { type: 'scene' }>,
): Promise<StudioSelectionPrevisVideo | null | undefined> {
  if (!selection.previsRevisionId || !selection.shotPlanId) {
    return undefined;
  }
  const revision = session.db.select().from(shotPlanPrevisRevisions).where(and(
    eq(shotPlanPrevisRevisions.id, selection.previsRevisionId),
    eq(shotPlanPrevisRevisions.shotPlanId, selection.shotPlanId),
  )).get();
  if (!revision) {
    return null;
  }
  const coverage = selection.previsCoverageVideoId
    ? readRevisionCoverageVideoRecord(session, revision.id, selection.previsCoverageVideoId)
    : null;
  if (selection.previsCoverageVideoId && !coverage) {
    return null;
  }
  // Coverage times need the revision's frame rate from its playback.json. The
  // Previs tab shows a revision whose playback.json is unavailable with a
  // warning; its coverage video is then named by camera only.
  const frameRate = coverage ? (await readPrevisDisplay(session, files, revision.sourceDirectory)).playback?.frameRate : undefined;
  const video: PrevisVideoIdentity | null = !coverage
    ? { kind: 'edit' }
    : frameRate
      ? { kind: 'coverage', cameraLabel: coverage.cameraLabel, startFrame: coverage.startFrame, endFrame: coverage.endFrame, frameRate }
      : null;
  const name = video
    ? formatPrevisVideoName({ revisionNumber: revision.number, video })
    : `Revision ${revision.number} · ${coverage!.cameraLabel}`;
  return {
    shotPlanId: selection.shotPlanId,
    revisionId: revision.id,
    revisionNumber: revision.number,
    coverageVideoId: coverage?.id ?? null,
    name,
  };
}
