import type { CastStandIn, PropStandIn } from '../../client/stand-ins/types.js';
import { parseStoredStagingDocument, type StoredStagingDocument } from '../staging-json/stored-document.js';
import { invalid, stagingJsonShapeIssues } from '../staging-json/validator.js';

const INVALID = 'CORE_STAND_IN_INVALID';
const STORED_INVALID = 'CORE_STAND_IN_STORED_INVALID';

export function assertCastStandIn(standIn: unknown, filePath?: string): asserts standIn is CastStandIn {
  assertStandIn('castStandIn', standIn, 'renku cast stand-in schema', filePath);
}

export function assertPropStandIn(standIn: unknown, filePath?: string): asserts standIn is PropStandIn {
  assertStandIn('propStandIn', standIn, 'renku prop stand-in schema', filePath);
}

export function parseStoredCastStandIn(text: string, castMemberId: string): StoredStagingDocument<CastStandIn> {
  return parseStoredStagingDocument<CastStandIn>({
    kind: 'castStandIn',
    field: 'standIn',
    text,
    code: STORED_INVALID,
    path: ['castMember', castMemberId, 'standIn'],
    suggestion: 'Write the stand-in again with `renku cast stand-in write`.',
  });
}

export function parseStoredPropStandIn(text: string, propId: string): StoredStagingDocument<PropStandIn> {
  return parseStoredStagingDocument<PropStandIn>({
    kind: 'propStandIn',
    field: 'standIn',
    text,
    code: STORED_INVALID,
    path: ['prop', propId, 'standIn'],
    suggestion: 'Write the stand-in again with `renku prop stand-in write`.',
  });
}

function assertStandIn(kind: 'castStandIn' | 'propStandIn', value: unknown, schemaCommand: string, filePath?: string): void {
  const context = {
    code: INVALID,
    suggestion: `Print the contract with \`${schemaCommand}\`, fix the reported issues and write the stand-in again.`,
    ...(filePath ? { filePath } : {}),
  };
  const issues = stagingJsonShapeIssues(kind, value, context);
  if (issues.length > 0) {
    throw invalid(context, issues, 'The stand-in failed validation.');
  }
}
