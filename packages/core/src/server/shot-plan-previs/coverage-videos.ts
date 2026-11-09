import { and, asc, eq } from 'drizzle-orm';
import type { PrevisCoverageVideo } from '../../client/shot-plan-previs.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { shotPlanPrevisCoverageVideos } from '../schema/shot-plan-previs.js';
import type { WrittenPrevisCoverageVideo } from './revision-writer.js';

type CoverageVideoRow = typeof shotPlanPrevisCoverageVideos.$inferSelect;

/** A revision's coverage videos in time order, then camera. */
export function readPrevisCoverageVideoRecords(session: DatabaseSession, previsRevisionId: string): CoverageVideoRow[] {
  return session.db.select().from(shotPlanPrevisCoverageVideos)
    .where(eq(shotPlanPrevisCoverageVideos.previsRevisionId, previsRevisionId))
    .orderBy(asc(shotPlanPrevisCoverageVideos.startFrame), asc(shotPlanPrevisCoverageVideos.cameraKey)).all();
}

/** One coverage video, only when it belongs to the given revision. */
export function readRevisionCoverageVideoRecord(
  session: DatabaseSession,
  previsRevisionId: string,
  coverageVideoId: string,
): CoverageVideoRow | null {
  return session.db.select().from(shotPlanPrevisCoverageVideos).where(and(
    eq(shotPlanPrevisCoverageVideos.id, coverageVideoId),
    eq(shotPlanPrevisCoverageVideos.previsRevisionId, previsRevisionId),
  )).get() ?? null;
}

export function projectPrevisCoverageVideos(session: DatabaseSession, previsRevisionId: string): PrevisCoverageVideo[] {
  return readPrevisCoverageVideoRecords(session, previsRevisionId).map((row) => ({
    id: row.id,
    cameraKey: row.cameraKey,
    cameraLabel: row.cameraLabel,
    startFrame: row.startFrame,
    endFrame: row.endFrame,
    video: readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId: row.assetFileId }),
  }));
}

export function writtenPrevisCoverageVideos(session: DatabaseSession, previsRevisionId: string): WrittenPrevisCoverageVideo[] {
  return readPrevisCoverageVideoRecords(session, previsRevisionId).map((row) => ({
    id: row.id,
    cameraKey: row.cameraKey,
    cameraLabel: row.cameraLabel,
    startFrame: row.startFrame,
    endFrame: row.endFrame,
    assetFileId: row.assetFileId,
  }));
}
