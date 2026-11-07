import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ShotPlanStaging } from '../../client/shot-plan-staging/types.js';
import { isAssetFileAvailableInSession } from '../asset-files/projection.js';
import { readAssetFileRecordIncludingDiscarded } from '../database/access/asset-files.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readLocationSetLayoutRecord } from '../location-set-layouts/persistence.js';
import { stagingJsonIssue, type StagingJsonIssueContext } from '../staging-json/validator.js';
import { readCastStandInRecords, readPropStandInRecords } from '../stand-ins/persistence.js';

/** Project facts the reference checks need, read in one session. */
export interface StagingProjectFacts {
  /** Existing Cast Members by id, and whether each has a stand-in. */
  castMembers: ReadonlyMap<string, { hasStandIn: boolean }>;
  props: ReadonlyMap<string, { hasStandIn: boolean }>;
  /** `null` when the staging names no Location or the Location does not exist. */
  location: { hasLayout: boolean } | null;
  /** Available Asset Files by id. */
  assetFiles: ReadonlyMap<string, { mediaKind: string; authoredFromShotPlanId: string | null }>;
}

type ReferenceCheck = (input: {
  staging: ShotPlanStaging;
  shotPlanId: string;
  facts: StagingProjectFacts;
  context: StagingJsonIssueContext;
}) => DiagnosticIssue[];

const MISSING = 'CORE_STAGING_REFERENCE_MISSING';
const KIND = 'CORE_STAGING_REFERENCE_KIND';

/** One check per kind of project reference a staging makes. */
const REFERENCE_CHECKS: ReferenceCheck[] = [
  ({ staging, facts, context }) => staging.cast.flatMap((entry, index) => standInIssues(
    facts.castMembers.get(entry.castMemberId), { label: 'Cast Member', id: entry.castMemberId }, 'renku cast stand-in write', ['cast', String(index), 'castMemberId'], context)),
  ({ staging, facts, context }) => staging.props.flatMap((entry, index) => standInIssues(
    facts.props.get(entry.propId), { label: 'Prop', id: entry.propId }, 'renku prop stand-in write', ['props', String(index), 'propId'], context)),
  ({ staging, facts, context }) => {
    if (staging.locationId === null) {
      return [];
    }
    if (!facts.location) {
      return [stagingJsonIssue(`Unknown Location id: ${staging.locationId}.`, ['locationId'], context, MISSING)];
    }
    return facts.location.hasLayout ? [] : [stagingJsonIssue(
      `Location ${staging.locationId} has no set layout yet. Write one with \`renku location set-layout write\`.`,
      ['locationId'], context, MISSING)];
  },
  ({ staging, shotPlanId, facts, context }) => staging.dressing.flatMap((entry, index) => {
    if (!entry.imageCard) {
      return [];
    }
    const path = ['dressing', String(index), 'imageCard', 'assetFileId'];
    const file = facts.assetFiles.get(entry.imageCard.assetFileId);
    if (!file) {
      return [stagingJsonIssue(`Image card file is not an available Asset File: ${entry.imageCard.assetFileId}.`, path, context, MISSING)];
    }
    if (file.mediaKind !== 'image' || file.authoredFromShotPlanId !== shotPlanId) {
      return [stagingJsonIssue('An image card must show an image that belongs to this Shot Plan.', path, context, KIND)];
    }
    return [];
  }),
  ({ staging, facts, context }) => staging.dialogue.flatMap((line, index) => {
    if (!line.audio) {
      return [];
    }
    const path = ['dialogue', String(index), 'audio', 'assetFileId'];
    const file = facts.assetFiles.get(line.audio.assetFileId);
    if (!file) {
      return [stagingJsonIssue(`Line audio is not an available Asset File: ${line.audio.assetFileId}.`, path, context, MISSING)];
    }
    return file.mediaKind === 'audio' ? [] : [stagingJsonIssue('Line audio must be an audio file.', path, context, KIND)];
  }),
];

export function stagingReferenceIssues(input: Parameters<ReferenceCheck>[0]): DiagnosticIssue[] {
  return REFERENCE_CHECKS.flatMap((check) => check(input));
}

export function readStagingProjectFacts(session: DatabaseSession, staging: ShotPlanStaging): StagingProjectFacts {
  const castMembers = new Map(readCastStandInRecords(session, staging.cast.map((entry) => entry.castMemberId))
    .map((record) => [record.castMemberId, { hasStandIn: record.stored !== null }]));
  const props = new Map(readPropStandInRecords(session, staging.props.map((entry) => entry.propId))
    .map((record) => [record.propId, { hasStandIn: record.stored !== null }]));
  const locationRecord = staging.locationId === null ? null : readLocationSetLayoutRecord(session, staging.locationId);
  const assetFiles = new Map<string, { mediaKind: string; authoredFromShotPlanId: string | null }>();
  for (const assetFileId of stagingAssetFileIds(staging)) {
    const record = readAssetFileRecordIncludingDiscarded(session, assetFileId);
    if (record && isAssetFileAvailableInSession(session, record)) {
      assetFiles.set(assetFileId, { mediaKind: record.mediaKind, authoredFromShotPlanId: record.authoredFromShotPlanId });
    }
  }
  return {
    castMembers,
    props,
    location: locationRecord ? { hasLayout: locationRecord.stored !== null } : null,
    assetFiles,
  };
}

export function stagingAssetFileIds(staging: ShotPlanStaging): string[] {
  return [...new Set([
    ...staging.dressing.flatMap((entry) => entry.imageCard ? [entry.imageCard.assetFileId] : []),
    ...staging.dialogue.flatMap((line) => line.audio ? [line.audio.assetFileId] : []),
  ])];
}

function standInIssues(
  fact: { hasStandIn: boolean } | undefined,
  owner: { label: string; id: string },
  command: string,
  path: string[],
  context: StagingJsonIssueContext
): DiagnosticIssue[] {
  if (!fact) {
    return [stagingJsonIssue(`Unknown ${owner.label} id: ${owner.id}.`, path, context, MISSING)];
  }
  return fact.hasStandIn ? [] : [stagingJsonIssue(
    `${owner.label} ${owner.id} has no stand-in yet. Write one with \`${command}\`.`, path, context, MISSING)];
}
