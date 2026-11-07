import { eq, max } from 'drizzle-orm';
import type { ShotPlanStagingReport } from '../../client/shot-plan-staging/types.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { shotPlanPrevisRevisions } from '../schema/index.js';
import {
  studioCastMemberSurfaceResourceKey,
  studioLocationSurfaceResourceKey,
  studioPropSurfaceResourceKey,
  studioSceneShotPlansResourceKey,
  studioShotPlanAssetFilesResourceKey,
  studioShotPlanStagingResourceKey,
} from '../studio-coordination/resource-keys.js';
import { readShotPlanStagingRecord } from './persistence.js';
import { requireStagingPrevisPlan } from './plan-rules.js';
import { resolvedStagingHash, resolveShotPlanStaging } from './resolution.js';

export function projectShotPlanStaging(session: DatabaseSession, shotPlanId: string): ShotPlanStagingReport {
  const plan = requireStagingPrevisPlan(session, shotPlanId);
  const record = readShotPlanStagingRecord(session, shotPlanId);
  const staging = record ? resolveShotPlanStaging(session, record) : null;
  const last = session.db.select({ number: max(shotPlanPrevisRevisions.number) }).from(shotPlanPrevisRevisions)
    .where(eq(shotPlanPrevisRevisions.shotPlanId, shotPlanId)).get();
  return {
    project: readProjectReference(session),
    shotPlanId,
    sceneId: plan.sceneId,
    title: plan.title,
    staging,
    resolvedHash: staging ? resolvedStagingHash(staging) : null,
    nextRevisionNumber: (last?.number ?? 0) + 1,
    resourceKeys: [
      studioShotPlanStagingResourceKey(shotPlanId),
      studioSceneShotPlansResourceKey(plan.sceneId),
      studioShotPlanAssetFilesResourceKey(shotPlanId),
      ...(staging?.location ? [studioLocationSurfaceResourceKey(staging.location.locationId)] : []),
      ...(staging?.castStandIns.map((entry) => studioCastMemberSurfaceResourceKey(entry.castMemberId)) ?? []),
      ...(staging?.propStandIns.map((entry) => studioPropSurfaceResourceKey(entry.propId)) ?? []),
    ],
  };
}
