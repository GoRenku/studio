import { createHash } from 'node:crypto';
import type { ResolvedStaging, ResolvedStagingAssetFile } from '../../client/shot-plan-staging/types.js';
import { readAssetFileRecordIncludingDiscarded } from '../database/access/asset-files.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readLocationSetLayoutRecord } from '../location-set-layouts/persistence.js';
import { ProjectDataError } from '../project-data-error.js';
import { readCastStandInRecords, readPropStandInRecords } from '../stand-ins/persistence.js';
import type { ShotPlanStagingRecord } from './persistence.js';
import { readStagingProjectFacts, stagingAssetFileIds, stagingReferenceIssues } from './reference-validation.js';

/**
 * Combines a stored staging with the shared set layout, stand-ins and files it
 * uses. Fails when any of them is missing, so a renderer never guesses.
 */
export function resolveShotPlanStaging(session: DatabaseSession, record: ShotPlanStagingRecord): ResolvedStaging {
  const { staging } = record;
  const context = {
    code: 'CORE_STAGING_REFERENCE_MISSING',
    suggestion: 'Restore or write the missing shared documents, or update the staging with `renku shot-plan staging write`.',
    basePath: ['staging'],
  };
  const issues = stagingReferenceIssues({
    staging,
    shotPlanId: record.shotPlanId,
    facts: readStagingProjectFacts(session, staging),
    context,
  });
  if (issues.length > 0) {
    throw new ProjectDataError(context.code, `The staging of Shot Plan ${record.shotPlanId} uses project data that is not available.`, {
      issues,
      suggestion: context.suggestion,
    });
  }
  const locationRecord = staging.locationId === null ? null : readLocationSetLayoutRecord(session, staging.locationId);
  const castRecords = new Map(readCastStandInRecords(session, staging.cast.map((entry) => entry.castMemberId))
    .map((entry) => [entry.castMemberId, entry]));
  const propRecords = new Map(readPropStandInRecords(session, staging.props.map((entry) => entry.propId))
    .map((entry) => [entry.propId, entry]));
  return {
    version: record.version,
    staging,
    location: locationRecord?.stored
      ? {
          locationId: locationRecord.locationId,
          name: locationRecord.name,
          version: locationRecord.stored.version,
          layout: locationRecord.stored.document,
        }
      : null,
    castStandIns: staging.cast.map((entry) => {
      const castRecord = castRecords.get(entry.castMemberId)!;
      return { castMemberId: entry.castMemberId, name: castRecord.name, version: castRecord.stored!.version, standIn: castRecord.stored!.document };
    }),
    propStandIns: staging.props.map((entry) => {
      const propRecord = propRecords.get(entry.propId)!;
      return { propId: entry.propId, name: propRecord.name, version: propRecord.stored!.version, standIn: propRecord.stored!.document };
    }),
    assetFiles: stagingAssetFileIds(staging).map((assetFileId): ResolvedStagingAssetFile => {
      const file = readAssetFileRecordIncludingDiscarded(session, assetFileId)!;
      return {
        assetFileId,
        mediaKind: file.mediaKind as ResolvedStagingAssetFile['mediaKind'],
        projectRelativePath: file.projectRelativePath,
        mimeType: file.mimeType,
      };
    }),
  };
}

/** A fingerprint of everything a recording renders. */
export function resolvedStagingHash(resolved: ResolvedStaging): string {
  return createHash('sha256').update(JSON.stringify(resolved)).digest('hex');
}
