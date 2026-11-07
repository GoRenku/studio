import { eq } from 'drizzle-orm';
import type { ShotPlanStaging } from '../../client/shot-plan-staging/types.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { shotPlanStagings } from '../schema/index.js';
import { parseStagingJsonText } from '../staging-json/validator.js';
import { stagingStructureIssues } from './structure-validation.js';

export interface ShotPlanStagingRecord {
  shotPlanId: string;
  version: number;
  staging: ShotPlanStaging;
  updatedAt: string;
}

const STORED_INVALID = 'CORE_STAGING_STORED_INVALID';

/** The only reader of `shot_plan_staging`. Stored JSON is validated on every read. */
export function readShotPlanStagingRecord(session: DatabaseSession, shotPlanId: string): ShotPlanStagingRecord | null {
  const row = session.db.select().from(shotPlanStagings).where(eq(shotPlanStagings.shotPlanId, shotPlanId)).get();
  if (!row) {
    return null;
  }
  const context = {
    code: STORED_INVALID,
    suggestion: 'Write the staging again with `renku shot-plan staging write`.',
    basePath: ['shotPlan', shotPlanId, 'staging'],
  };
  const value = parseStagingJsonText(row.stagingJson, context);
  const issues = stagingStructureIssues(value, context).map((issue) => ({ ...issue, code: STORED_INVALID }));
  if (issues.length > 0 || !Number.isSafeInteger(row.version) || row.version < 1) {
    throw new ProjectDataError(STORED_INVALID, `The stored staging of Shot Plan ${shotPlanId} does not match the current contract.`, {
      issues,
      suggestion: context.suggestion,
    });
  }
  return { shotPlanId, version: row.version, staging: value as ShotPlanStaging, updatedAt: row.updatedAt };
}

export function writeShotPlanStagingRecord(session: DatabaseSession, record: ShotPlanStagingRecord): void {
  const values = {
    shotPlanId: record.shotPlanId,
    stagingJson: JSON.stringify(record.staging),
    version: record.version,
    updatedAt: record.updatedAt,
  };
  session.db
    .insert(shotPlanStagings)
    .values(values)
    .onConflictDoUpdate({ target: shotPlanStagings.shotPlanId, set: values })
    .run();
}
