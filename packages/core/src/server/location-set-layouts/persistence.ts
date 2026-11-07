import { eq } from 'drizzle-orm';
import type { LocationSetLayout } from '../../client/location-set-layouts/types.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { locations } from '../schema/index.js';
import { serializeStoredStagingDocument, type StoredStagingDocument } from '../staging-json/stored-document.js';
import { parseStoredLocationSetLayout } from './validation.js';

export interface LocationSetLayoutRecord {
  locationId: string;
  name: string;
  stored: StoredStagingDocument<LocationSetLayout> | null;
}

/** The only reader of `location.set_layout`. Returns `null` when the Location does not exist. */
export function readLocationSetLayoutRecord(session: DatabaseSession, locationId: string): LocationSetLayoutRecord | null {
  const row = session.db
    .select({ id: locations.id, name: locations.name, setLayout: locations.setLayout })
    .from(locations)
    .where(eq(locations.id, locationId))
    .get();
  if (!row) {
    return null;
  }
  return {
    locationId: row.id,
    name: row.name,
    stored: row.setLayout === null ? null : parseStoredLocationSetLayout(row.setLayout, row.id),
  };
}

export function writeLocationSetLayoutRecord(
  session: DatabaseSession,
  locationId: string,
  stored: StoredStagingDocument<LocationSetLayout>
): void {
  session.db
    .update(locations)
    .set({ setLayout: serializeStoredStagingDocument('layout', stored) })
    .where(eq(locations.id, locationId))
    .run();
}
