import { asc, desc, eq } from 'drizzle-orm';
import { readPrevisDisplay } from './playback.js';
import { projectPrevisCoverageVideos } from './coverage-videos.js';
import { projectShotPlanClips } from '../shot-plan-clips/projection.js';
import type { ShotPlanPrevisReport } from '../../client/shot-plan-previs.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { readProjectRecord } from '../database/access/project.js';
import { requireShotPlanRecord } from '../database/access/shot-plans/plan-records.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { joinProjectRelativePath } from '../files/project-relative-paths.js';
import { requireShotPlanStorageContext } from '../project-asset-files/destinations/shot-plan.js';
import { ProjectDataError } from '../project-data-error.js';
import { shotPlanPrevisRevisions } from '../schema/shot-plan-previs.js';
import { studioSceneShotPlansResourceKey } from '../studio-coordination/resource-keys.js';

/** The plan's Previs revisions, or only `revision`: its id, or `latest`. */
export async function projectShotPlanPrevis(session: DatabaseSession, projectFolder: string, files: ProjectFileStore, shotPlanId: string, revision?: string): Promise<ShotPlanPrevisReport> {
  const plan = requireShotPlanRecord(session, shotPlanId);
  if (plan.type !== 'previs') {
    throw new ProjectDataError('CORE_SHOT_PLAN_TYPE_INVALID', 'This operation requires a Previs plan.');
  }
  const project = readProjectRecord(session)!;
  const root = requireShotPlanStorageContext(session, shotPlanId).root;
  const allRows = session.db.select().from(shotPlanPrevisRevisions)
    .where(eq(shotPlanPrevisRevisions.shotPlanId, shotPlanId))
    .orderBy(asc(shotPlanPrevisRevisions.number)).all();
  const rows = revision === undefined ? allRows : [selectPrevisRevision(allRows, revision)];
  const resourceKeys = new Set([studioSceneShotPlansResourceKey(plan.sceneId)]);
  const revisions = await Promise.all(rows.map(async (row) => {
    const render = readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId: row.assetFileId });
    const clips = projectShotPlanClips(session, shotPlanId, row.id);
    for (const key of clips.resourceKeys) {
      resourceKeys.add(key);
    }
    return {
      id: row.id, number: row.number, sourceDirectory: row.sourceDirectory, createdAt: row.createdAt, render,
      coverageVideos: projectPrevisCoverageVideos(session, row.id),
      ...await readPrevisDisplay(session, files, row.sourceDirectory),
      clips,
    };
  }));
  return {
    project: { projectName: project.projectName, projectFolder },
    shotPlanId,
    sourceDirectory: joinProjectRelativePath(root, 'previs', 'source'),
    revisions,
    resourceKeys: [...resourceKeys],
  };
}

function selectPrevisRevision<Row extends { id: string }>(rows: Row[], revision: string): Row {
  const row = revision === 'latest' ? rows[rows.length - 1] : rows.find((candidate) => candidate.id === revision);
  if (!row) {
    throw new ProjectDataError('CORE_PREVIS_REVISION_NOT_FOUND', rows.length === 0
      ? 'This Previs plan has no revisions yet.'
      : `Previs revision ${revision} is not a revision of this plan.`, {
      suggestion: 'Pass a revision id from `renku shot-plan previs show`, or latest.',
    });
  }
  return row;
}

export function readLatestPrevisRender(session: DatabaseSession, shotPlanId: string) {
  const revision = session.db.select({ assetFileId: shotPlanPrevisRevisions.assetFileId }).from(shotPlanPrevisRevisions)
    .where(eq(shotPlanPrevisRevisions.shotPlanId, shotPlanId)).orderBy(desc(shotPlanPrevisRevisions.number)).limit(1).get();
  return revision ? readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId: revision.assetFileId }) : null;
}
