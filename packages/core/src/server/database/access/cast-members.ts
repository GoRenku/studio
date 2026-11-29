import { asc, eq, notInArray } from 'drizzle-orm';
import {
  assetFiles,
  castDesigns,
  castDesignState,
  castLooks,
  castMembers,
  castVoices,
} from '../../schema/index.js';
import type { DatabaseSession } from '../lifecycle/store.js';
import { assetFileOwnerKey } from '../../asset-files/owner-keys.js';
import type { CastMemberDescription } from '../../../client/profile-descriptions/model.js';
import {
  parseStoredCastMemberDescription,
  serializeProfileDescription,
} from '../../profile-descriptions/validator.js';

export interface CastMemberRecord {
  id: string;
  handle: string;
  name: string;
  role: string | null;
  isVoiceOver: boolean;
  age: number | null;
  want: string | null;
  need: string | null;
  arc: string | null;
  voiceNotes: string | null;
  description: CastMemberDescription | null;
  position: number;
  kind: string;
}

export function listCastMemberRecords(session: DatabaseSession): CastMemberRecord[] {
  return session.db
    .select()
    .from(castMembers)
    .orderBy(asc(castMembers.position))
    .all()
    .map(toCastMemberRecord);
}

export function readCastMemberRecord(
  session: DatabaseSession,
  castMemberId: string
): CastMemberRecord | null {
  const row =
    session.db
      .select()
      .from(castMembers)
      .where(eq(castMembers.id, castMemberId))
      .get() ?? null;
  return row ? toCastMemberRecord(row) : null;
}

function toCastMemberRecord(row: typeof castMembers.$inferSelect): CastMemberRecord {
  // The character arc and stand-in columns are read only through their own modules.
  const { characterArc: _characterArc, standIn: _standIn, ...fields } = row;
  return {
    ...fields,
    description: parseStoredCastMemberDescription(row.description, row.id) ?? null,
    kind: row.role ?? 'character',
  };
}

export interface CastMemberAuthoringRecord {
  id: string;
  handle: string;
  name: string;
  role?: string;
  isVoiceOver?: boolean;
  age?: number;
  want?: string;
  need?: string;
  arc?: string;
  voiceNotes?: string;
  description?: CastMemberDescription;
}

export interface CastMemberDeleteDependencySummary {
  assetFileCount: number;
  designCount: number;
  activeDesignStateCount: number;
  lookCount: number;
  voiceCount: number;
}

export function replaceCastMemberAuthoringRecords(
  session: DatabaseSession,
  records: CastMemberAuthoringRecord[]
): void {
  records.forEach((record, position) => {
    const values = {
      id: record.id,
      handle: record.handle,
      name: record.name,
      role: record.role ?? null,
      isVoiceOver: record.isVoiceOver ?? false,
      age: record.age ?? null,
      want: record.want ?? null,
      need: record.need ?? null,
      arc: record.arc ?? null,
      voiceNotes: record.voiceNotes ?? null,
      description: serializeProfileDescription(record.description),
      position,
    };
    const existing = session.db
      .select({ id: castMembers.id })
      .from(castMembers)
      .where(eq(castMembers.id, record.id))
      .get();
    if (existing) {
      session.db.update(castMembers).set(values).where(eq(castMembers.id, record.id)).run();
    } else {
      session.db.insert(castMembers).values(values).run();
    }
  });

  const ids = records.map((record) => record.id);
  if (ids.length === 0) {
    session.db.delete(castMembers).run();
    return;
  }
  session.db.delete(castMembers).where(notInArray(castMembers.id, ids)).run();
}

export function updateCastMemberVoiceOverRecord(
  session: DatabaseSession,
  input: { castMemberId: string; isVoiceOver: boolean }
): boolean {
  const result = session.db
    .update(castMembers)
    .set({ isVoiceOver: input.isVoiceOver })
    .where(eq(castMembers.id, input.castMemberId))
    .returning({ id: castMembers.id })
    .all();
  return result.length > 0;
}

export function listCastAssetFileRoleRecords(
  session: DatabaseSession,
  castMemberId: string
): Array<{ type: string }> {
  return session.db
    .select({ type: assetFiles.type })
    .from(assetFiles)
    .where(eq(assetFiles.ownerKey, assetFileOwnerKey({ kind: 'castMember', id: castMemberId })))
    .all();
}

export function readCastMemberDeleteDependencySummary(
  session: DatabaseSession,
  castMemberId: string
): CastMemberDeleteDependencySummary {
  return {
    assetFileCount: session.db
      .select({ id: assetFiles.id })
      .from(assetFiles)
      .where(eq(assetFiles.ownerKey, assetFileOwnerKey({ kind: 'castMember', id: castMemberId })))
      .all().length,
    designCount: session.db
      .select({ id: castDesigns.id })
      .from(castDesigns)
      .where(eq(castDesigns.castMemberId, castMemberId))
      .all().length,
    activeDesignStateCount: session.db
      .select({ castMemberId: castDesignState.castMemberId })
      .from(castDesignState)
      .where(eq(castDesignState.castMemberId, castMemberId))
      .all().length,
    lookCount: session.db
      .select({ id: castLooks.id })
      .from(castLooks)
      .where(eq(castLooks.castMemberId, castMemberId))
      .all().length,
    voiceCount: session.db
      .select({ id: castVoices.id })
      .from(castVoices)
      .where(eq(castVoices.castMemberId, castMemberId))
      .all().length,
  };
}
