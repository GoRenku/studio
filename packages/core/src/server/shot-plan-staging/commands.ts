import type {
  ReadShotPlanStagingInput,
  ShotPlanStagingReport,
  WriteShotPlanStagingInput,
} from '../../client/shot-plan-staging/types.js';
import { withProject } from '../project-operation.js';
import { nextDocumentVersion } from '../staging-json/document-version.js';
import { invalid } from '../staging-json/validator.js';
import { readShotPlanStagingRecord, writeShotPlanStagingRecord } from './persistence.js';
import { assertPlanCanStartStaging, requireStagingPrevisPlan } from './plan-rules.js';
import { projectShotPlanStaging } from './projection.js';
import { readStagingProjectFacts, stagingReferenceIssues } from './reference-validation.js';
import { STAGING_SUGGESTION, stagingStructureIssues } from './structure-validation.js';

export async function readShotPlanStaging(input: ReadShotPlanStagingInput): Promise<ShotPlanStagingReport> {
  return withProject(input, ({ session }) => projectShotPlanStaging(session, input.shotPlanId));
}

/** Replaces the whole staging after full validation. Nothing is written when any check fails. */
export async function writeShotPlanStaging(input: WriteShotPlanStagingInput): Promise<ShotPlanStagingReport> {
  return withProject(input, ({ session }) => {
    const context = { code: 'CORE_STAGING_INVALID', suggestion: STAGING_SUGGESTION, ...(input.filePath ? { filePath: input.filePath } : {}) };
    const structureIssues = stagingStructureIssues(input.staging, context);
    if (structureIssues.length > 0) {
      throw invalid(context, structureIssues, 'The staging failed validation.');
    }
    requireStagingPrevisPlan(session, input.shotPlanId);
    const referenceIssues = stagingReferenceIssues({
      staging: input.staging,
      shotPlanId: input.shotPlanId,
      facts: readStagingProjectFacts(session, input.staging),
      context,
    });
    if (referenceIssues.length > 0) {
      throw invalid(context, referenceIssues, 'The staging uses project data that is not available.');
    }
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      const record = readShotPlanStagingRecord(current, input.shotPlanId);
      if (!record) {
        assertPlanCanStartStaging(current, input.shotPlanId);
      }
      const version = nextDocumentVersion({
        current: record?.version ?? null,
        expected: input.expectedVersion,
        code: 'CORE_STAGING_VERSION_CONFLICT',
        documentName: 'staging',
        suggestion: 'Read the current staging with `renku shot-plan staging show`, apply your change to it and write again.',
      });
      writeShotPlanStagingRecord(current, {
        shotPlanId: input.shotPlanId,
        version,
        staging: input.staging,
        updatedAt: new Date().toISOString(),
      });
    });
    return projectShotPlanStaging(session, input.shotPlanId);
  });
}
