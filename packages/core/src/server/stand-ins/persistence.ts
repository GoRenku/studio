import { eq, inArray } from 'drizzle-orm';
import type { CastStandIn, PropStandIn } from '../../client/stand-ins/types.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { castMembers, props } from '../schema/index.js';
import { serializeStoredStagingDocument, type StoredStagingDocument } from '../staging-json/stored-document.js';
import { parseStoredCastStandIn, parseStoredPropStandIn } from './validation.js';

export interface CastStandInRecord {
  castMemberId: string;
  name: string;
  stored: StoredStagingDocument<CastStandIn> | null;
}

export interface PropStandInRecord {
  propId: string;
  name: string;
  stored: StoredStagingDocument<PropStandIn> | null;
}

/** The only reader of `cast_member.stand_in`. Missing Cast Members are left out. */
export function readCastStandInRecords(session: DatabaseSession, castMemberIds: readonly string[]): CastStandInRecord[] {
  if (castMemberIds.length === 0) {
    return [];
  }
  return session.db
    .select({ id: castMembers.id, name: castMembers.name, standIn: castMembers.standIn })
    .from(castMembers)
    .where(inArray(castMembers.id, [...castMemberIds]))
    .all()
    .map((row) => ({
      castMemberId: row.id,
      name: row.name,
      stored: row.standIn === null ? null : parseStoredCastStandIn(row.standIn, row.id),
    }));
}

/** The only reader of `prop.stand_in`. Missing Props are left out. */
export function readPropStandInRecords(session: DatabaseSession, propIds: readonly string[]): PropStandInRecord[] {
  if (propIds.length === 0) {
    return [];
  }
  return session.db
    .select({ id: props.id, name: props.name, standIn: props.standIn })
    .from(props)
    .where(inArray(props.id, [...propIds]))
    .all()
    .map((row) => ({
      propId: row.id,
      name: row.name,
      stored: row.standIn === null ? null : parseStoredPropStandIn(row.standIn, row.id),
    }));
}

export function writeCastStandInRecord(session: DatabaseSession, castMemberId: string, stored: StoredStagingDocument<CastStandIn>): void {
  session.db
    .update(castMembers)
    .set({ standIn: serializeStoredStagingDocument('standIn', stored) })
    .where(eq(castMembers.id, castMemberId))
    .run();
}

export function writePropStandInRecord(session: DatabaseSession, propId: string, stored: StoredStagingDocument<PropStandIn>): void {
  session.db
    .update(props)
    .set({ standIn: serializeStoredStagingDocument('standIn', stored) })
    .where(eq(props.id, propId))
    .run();
}
