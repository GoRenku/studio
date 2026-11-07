import type { PropStandInReport, ReadPropStandInInput, WritePropStandInInput } from '../../client/stand-ins/types.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { nextDocumentVersion } from '../staging-json/document-version.js';
import { studioPropSurfaceResourceKey } from '../studio-coordination/resource-keys.js';
import { readPropStandInRecords, writePropStandInRecord, type PropStandInRecord } from './persistence.js';
import { assertPropStandIn } from './validation.js';

export async function readPropStandIn(input: ReadPropStandInInput): Promise<PropStandInReport> {
  return withProject(input, ({ session }) => toReport(session, requireRecord(session, input.propId)));
}

export async function writePropStandIn(input: WritePropStandInInput): Promise<PropStandInReport> {
  return withProject(input, ({ session }) => {
    assertPropStandIn(input.standIn, input.filePath);
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      const record = requireRecord(current, input.propId);
      const version = nextDocumentVersion({
        current: record.stored?.version ?? null,
        expected: input.expectedVersion,
        code: 'CORE_STAND_IN_VERSION_CONFLICT',
        documentName: `stand-in of ${record.name}`,
        suggestion: 'Read the current stand-in with `renku prop stand-in show`, apply your change to it and write again.',
      });
      writePropStandInRecord(current, input.propId, { version, document: input.standIn });
    });
    return toReport(session, requireRecord(session, input.propId));
  });
}

function requireRecord(session: DatabaseSession, propId: string): PropStandInRecord {
  const record = readPropStandInRecords(session, [propId])[0];
  if (!record) {
    throw new ProjectDataError('PROJECT_DATA205', 'Prop was not found.', {
      suggestion: 'Check the id from `renku prop list --json`.',
    });
  }
  return record;
}

function toReport(session: DatabaseSession, record: PropStandInRecord): PropStandInReport {
  return {
    project: readProjectReference(session),
    propId: record.propId,
    name: record.name,
    version: record.stored?.version ?? null,
    standIn: record.stored?.document ?? null,
    resourceKeys: [studioPropSurfaceResourceKey(record.propId)],
  };
}
