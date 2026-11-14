import type { GenerationJobImport } from '../../client/generation-jobs.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import { updateGenerationJobStatus, type GenerationJobRecord } from '../database/access/generation-jobs.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { buildGenerationJobProvenance } from './provenance.js';
import { requireGenerationJobRecord } from './projection.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

/** Where imported media came from: its provenance document, or the recorded job that made it and the provider's receipt. */
export interface ImportedMediaSource {
  generationProvenance?: MediaGenerationProvenance;
  generationJob?: GenerationJobImport;
}

/** The provenance an import writes, and the recorded job it imports from, if any. */
export interface ResolvedImportedMediaSource {
  generationProvenance?: MediaGenerationProvenance;
  generationJobId?: string;
}

export async function resolveImportedMediaSource(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  source: ImportedMediaSource;
  providerCatalog: ProviderCatalog;
}): Promise<ResolvedImportedMediaSource> {
  const { generationProvenance, generationJob } = input.source;
  if (generationJob === undefined) {
    return generationProvenance === undefined ? {} : { generationProvenance };
  }
  if (generationProvenance !== undefined) {
    throw new ProjectDataError(
      'CORE_GENERATION_IMPORT_SOURCE_CONFLICT',
      'An import takes a recorded job and its receipt, or a provenance document, not both.',
      { suggestion: 'Import media a recorded job made with the job and receipt only.' },
    );
  }
  const job = requireImportableGenerationJob(input.session, generationJob.jobId);
  return {
    generationProvenance: await buildGenerationJobProvenance({ files: input.files, job, receipt: generationJob.receipt, providerCatalog: input.providerCatalog }),
    generationJobId: job.id,
  };
}

/** A recorded job that still takes imports: any job that is not closed. */
export function requireImportableGenerationJob(session: DatabaseSession, jobId: string): GenerationJobRecord {
  const job = requireGenerationJobRecord(session, jobId);
  if (job.status === 'closed') {
    throw new ProjectDataError('CORE_GENERATION_JOB_CLOSED', `Generation job ${job.id} is closed (${job.closeReason}) and takes no imports.`);
  }
  return job;
}

/**
 * Runs an import's writes in one transaction with its jobs: each job is
 * checked to still take imports, and a job's first import marks it imported.
 */
export function withGenerationJobImports<T>(
  session: DatabaseSession,
  jobIds: readonly string[],
  write: (session: DatabaseSession) => T,
): T {
  const jobs = [...new Set(jobIds)];
  return session.db.transaction((tx) => {
    const current = { ...session, db: tx };
    const importable = jobs.map((jobId) => requireImportableGenerationJob(current, jobId));
    const result = write(current);
    const updatedAt = new Date().toISOString();
    for (const job of importable.filter((candidate) => candidate.status === 'submitted')) {
      updateGenerationJobStatus(current, { id: job.id, status: 'imported', closeReason: null, updatedAt });
    }
    return result;
  });
}
