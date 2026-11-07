import type {
  LocationSetLayoutReport,
  ReadLocationSetLayoutInput,
  WriteLocationSetLayoutInput,
} from '../../client/location-set-layouts/types.js';
import { readProjectReference } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { nextDocumentVersion } from '../staging-json/document-version.js';
import { studioLocationSurfaceResourceKey } from '../studio-coordination/resource-keys.js';
import { readLocationSetLayoutRecord, writeLocationSetLayoutRecord, type LocationSetLayoutRecord } from './persistence.js';
import { assertLocationSetLayout } from './validation.js';

export async function readLocationSetLayout(input: ReadLocationSetLayoutInput): Promise<LocationSetLayoutReport> {
  return withProject(input, ({ session }) => toReport(session, requireLocationSetLayoutRecord(session, input.locationId)));
}

export async function writeLocationSetLayout(input: WriteLocationSetLayoutInput): Promise<LocationSetLayoutReport> {
  return withProject(input, ({ session }) => {
    assertLocationSetLayout(input.layout, input.filePath);
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      const record = requireLocationSetLayoutRecord(current, input.locationId);
      const version = nextDocumentVersion({
        current: record.stored?.version ?? null,
        expected: input.expectedVersion,
        code: 'CORE_SET_LAYOUT_VERSION_CONFLICT',
        documentName: `set layout of ${record.name}`,
        suggestion: 'Read the current layout with `renku location set-layout show`, apply your change to it and write again.',
      });
      writeLocationSetLayoutRecord(current, input.locationId, { version, document: input.layout });
    });
    return toReport(session, requireLocationSetLayoutRecord(session, input.locationId));
  });
}

function requireLocationSetLayoutRecord(session: DatabaseSession, locationId: string): LocationSetLayoutRecord {
  const record = readLocationSetLayoutRecord(session, locationId);
  if (!record) {
    throw new ProjectDataError('PROJECT_DATA205', 'Location was not found.', {
      suggestion: 'Check the id from `renku location list --json`.',
    });
  }
  return record;
}

function toReport(session: DatabaseSession, record: LocationSetLayoutRecord): LocationSetLayoutReport {
  return {
    project: readProjectReference(session),
    locationId: record.locationId,
    locationName: record.name,
    version: record.stored?.version ?? null,
    layout: record.stored?.document ?? null,
    resourceKeys: [studioLocationSurfaceResourceKey(record.locationId)],
  };
}
