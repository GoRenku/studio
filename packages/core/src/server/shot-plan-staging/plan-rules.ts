import { eq } from 'drizzle-orm';
import { requireShotPlanRecord } from '../database/access/shot-plans/plan-records.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { shotPlanPrevisRevisions, shotPlanStagings } from '../schema/index.js';

/** Staging belongs to Previs plans only. */
export function requireStagingPrevisPlan(session: DatabaseSession, shotPlanId: string) {
  const plan = requireShotPlanRecord(session, shotPlanId);
  if (plan.type !== 'previs') {
    throw new ProjectDataError('CORE_STAGING_PLAN_NOT_PREVIS', 'Staging belongs to Previs plans; this Shot Plan is a shot list.', {
      suggestion: 'Create a Previs plan with `renku shot-plan create` and stage that plan.',
    });
  }
  return plan;
}

/**
 * A staging can start only on a Previs plan without revisions, so every
 * revision of a staging plan comes from its staging.
 */
export function assertPlanCanStartStaging(session: DatabaseSession, shotPlanId: string): void {
  const revision = session.db.select({ id: shotPlanPrevisRevisions.id }).from(shotPlanPrevisRevisions)
    .where(eq(shotPlanPrevisRevisions.shotPlanId, shotPlanId)).limit(1).get();
  if (revision) {
    throw new ProjectDataError(
      'CORE_STAGING_PLAN_HAS_SCRIPT_REVISIONS',
      'This Previs plan already has revisions registered from a script, so it cannot be staged.',
      { suggestion: 'Create a new Previs plan for the staging and keep this plan as it is.' }
    );
  }
}

export function shotPlanHasStaging(session: DatabaseSession, shotPlanId: string): boolean {
  return session.db.select({ id: shotPlanStagings.shotPlanId }).from(shotPlanStagings)
    .where(eq(shotPlanStagings.shotPlanId, shotPlanId)).get() !== undefined;
}
