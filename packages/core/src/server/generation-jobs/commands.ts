import type {
  GenerationJobCloseReason,
  GenerationJobCloseReport,
  GenerationJobRecordReport,
} from '../../client/generation-jobs.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import {
  insertGenerationJobRecords,
  readGenerationJobRecordByProviderJob,
  updateGenerationJobStatus,
  type GenerationJobRecord,
} from '../database/access/generation-jobs.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { createRandomIdGenerator, createUniqueIdAllocator, type ProjectIdGenerator } from '../entity-ids.js';
import { checkListItem, throwListIssues } from '../list-item-issues.js';
import { readReviewDocumentFile } from '../media-generation-review/review-file.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { withProject } from '../project-operation.js';
import { parseGenerationJobsDocument, type GenerationJobEntry } from './document.js';
import { requireGenerationJobRecord, toGenerationJob } from './projection.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

const CLOSE_REASONS = new Set<string>(['failed', 'cancelled']);

/**
 * Records the provider jobs a `generationJobs` document names. Every job is
 * checked first (its review must still have the approved hash, and the
 * provider job must not be recorded already), every issue is reported at
 * once, and then all are written together, or none.
 */
export async function recordGenerationJobs(input: RenkuConfigPathOptions & {
  projectName?: string;
  document: unknown;
  providerCatalog: ProviderCatalog;
  idGenerator?: ProjectIdGenerator;
}): Promise<GenerationJobRecordReport> {
  return withProject(input, async ({ session, files }) => {
    const parsed = parseGenerationJobsDocument(input.document);
    const issues = [...parsed.issues];
    const ids = createUniqueIdAllocator(input.idGenerator ?? createRandomIdGenerator());
    const now = new Date().toISOString();
    const records: GenerationJobRecord[] = [];
    for (const [index, entry] of parsed.jobs.entries()) {
      if (!entry) {
        continue;
      }
      const result = await checkListItem(['jobs', String(index)], async () => {
        const record = await checkGenerationJob({ files, entry, id: ids('genjob'), now, providerCatalog: input.providerCatalog });
        assertProviderJobNotRecorded(session, records, record);
        return record;
      });
      if (result.ok) {
        records.push(result.value);
      } else {
        issues.push(...result.issues);
      }
    }
    throwListIssues('CORE_GENERATION_JOB_RECORD_INVALID', 'The jobs document', issues);
    session.db.transaction((tx) => insertGenerationJobRecords({ ...session, db: tx }, records));
    return { valid: true, jobs: records.map(toGenerationJob) };
  });
}

/** Ends a job the provider failed or the person cancelled; a closed job takes no more imports. */
export async function closeGenerationJob(input: RenkuConfigPathOptions & {
  projectName?: string;
  jobId: string;
  reason: string;
}): Promise<GenerationJobCloseReport> {
  const reason = requireCloseReason(input.reason);
  return withProject(input, ({ session }) => {
    const record = requireGenerationJobRecord(session, input.jobId);
    if (record.status === 'closed') {
      throw new ProjectDataError('CORE_GENERATION_JOB_CLOSED', `Generation job ${record.id} is already closed (${record.closeReason}).`);
    }
    const updatedAt = new Date().toISOString();
    updateGenerationJobStatus(session, { id: record.id, status: 'closed', closeReason: reason, updatedAt });
    return { valid: true, job: toGenerationJob({ ...record, status: 'closed', closeReason: reason, updatedAt }) };
  });
}

async function checkGenerationJob(input: {
  files: ProjectFileStore;
  entry: GenerationJobEntry;
  id: string;
  now: string;
  providerCatalog: ProviderCatalog;
}): Promise<GenerationJobRecord> {
  const review = await readReviewDocumentFile({
    files: input.files,
    documentPath: input.entry.review,
    expectedRequestSha256: input.entry.expectedRequestSha256,
    providerCatalog: input.providerCatalog,
  });
  return {
    id: input.id,
    reviewPath: review.documentPath,
    requestSha256: review.requestSha256,
    provider: review.document.provider,
    model: review.document.model,
    providerJobId: input.entry.providerJobId,
    draftId: input.entry.draftId ?? null,
    status: 'submitted',
    closeReason: null,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

/** One provider job is one recorded job, so a repeated record cannot import its media twice under two ids. */
function assertProviderJobNotRecorded(session: DatabaseSession, pending: readonly GenerationJobRecord[], record: GenerationJobRecord): void {
  const existing = readGenerationJobRecordByProviderJob(session, record)
    ?? pending.find((candidate) => candidate.provider === record.provider && candidate.providerJobId === record.providerJobId);
  if (existing) {
    throw new ProjectDataError(
      'CORE_GENERATION_JOB_DUPLICATE',
      `${record.provider} job ${record.providerJobId} is already recorded${existing.id === record.id ? '' : ` as ${existing.id}`}.`,
      { suggestion: 'Use the recorded job; renku generation job list shows it.' },
    );
  }
}

function requireCloseReason(value: string): GenerationJobCloseReason {
  if (!CLOSE_REASONS.has(value)) {
    throw new ProjectDataError('CORE_GENERATION_JOB_CLOSE_REASON_INVALID', `A job closes as failed or cancelled, not ${value}.`, {
      suggestion: 'Use --reason failed when the provider failed the job, or --reason cancelled when it was cancelled.',
    });
  }
  return value as GenerationJobCloseReason;
}
