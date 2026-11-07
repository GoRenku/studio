import type { CastStandInReport, ReadCastStandInInput, WriteCastStandInInput } from '../../client/stand-ins/types.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { nextDocumentVersion } from '../staging-json/document-version.js';
import { studioCastMemberSurfaceResourceKey } from '../studio-coordination/resource-keys.js';
import { readCastStandInRecords, writeCastStandInRecord, type CastStandInRecord } from './persistence.js';
import { assertCastStandIn } from './validation.js';

export async function readCastStandIn(input: ReadCastStandInInput): Promise<CastStandInReport> {
  return withProject(input, ({ session }) => toReport(session, requireRecord(session, input.castMemberId)));
}

export async function writeCastStandIn(input: WriteCastStandInInput): Promise<CastStandInReport> {
  return withProject(input, ({ session }) => {
    assertCastStandIn(input.standIn, input.filePath);
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      const record = requireRecord(current, input.castMemberId);
      const version = nextDocumentVersion({
        current: record.stored?.version ?? null,
        expected: input.expectedVersion,
        code: 'CORE_STAND_IN_VERSION_CONFLICT',
        documentName: `stand-in of ${record.name}`,
        suggestion: 'Read the current stand-in with `renku cast stand-in show`, apply your change to it and write again.',
      });
      writeCastStandInRecord(current, input.castMemberId, { version, document: input.standIn });
    });
    return toReport(session, requireRecord(session, input.castMemberId));
  });
}

function requireRecord(session: DatabaseSession, castMemberId: string): CastStandInRecord {
  const record = readCastStandInRecords(session, [castMemberId])[0];
  if (!record) {
    throw new ProjectDataError('PROJECT_DATA205', 'Cast member was not found.', {
      suggestion: 'Check the id from `renku cast list --json`.',
    });
  }
  return record;
}

function toReport(session: DatabaseSession, record: CastStandInRecord): CastStandInReport {
  return {
    project: readProjectReference(session),
    castMemberId: record.castMemberId,
    name: record.name,
    version: record.stored?.version ?? null,
    standIn: record.stored?.document ?? null,
    resourceKeys: [studioCastMemberSurfaceResourceKey(record.castMemberId)],
  };
}
