import { and, asc, eq, sql } from 'drizzle-orm';
import type { GenerationJobCloseReason, GenerationJobStatus } from '../../../client/generation-jobs.js';
import { generationJobs } from '../../schema/index.js';
import type { DatabaseSession } from '../lifecycle/store.js';

export type GenerationJobRecord = typeof generationJobs.$inferSelect;

export function insertGenerationJobRecords(session: DatabaseSession, records: readonly GenerationJobRecord[]): void {
  if (records.length > 0) {
    session.db.insert(generationJobs).values([...records]).run();
  }
}

export function readGenerationJobRecord(session: DatabaseSession, id: string): GenerationJobRecord | null {
  return session.db.select().from(generationJobs).where(eq(generationJobs.id, id)).get() ?? null;
}

/** The job already recorded for a provider's job id, if any. */
export function readGenerationJobRecordByProviderJob(
  session: DatabaseSession,
  input: { provider: string; providerJobId: string },
): GenerationJobRecord | null {
  return session.db.select().from(generationJobs)
    .where(and(eq(generationJobs.provider, input.provider), eq(generationJobs.providerJobId, input.providerJobId)))
    .get() ?? null;
}

/** Jobs in the order they were recorded (a document's jobs share one time, so its order is the insert order); with a status, only jobs in that status. */
export function listGenerationJobRecords(
  session: DatabaseSession,
  input: { status?: GenerationJobStatus } = {},
): GenerationJobRecord[] {
  return session.db.select().from(generationJobs)
    .where(input.status === undefined ? undefined : eq(generationJobs.status, input.status))
    .orderBy(asc(generationJobs.createdAt), sql`rowid`)
    .all();
}

export function updateGenerationJobStatus(
  session: DatabaseSession,
  input: { id: string; status: GenerationJobStatus; closeReason: GenerationJobCloseReason | null; updatedAt: string },
): void {
  session.db.update(generationJobs)
    .set({ status: input.status, closeReason: input.closeReason, updatedAt: input.updatedAt })
    .where(eq(generationJobs.id, input.id))
    .run();
}
