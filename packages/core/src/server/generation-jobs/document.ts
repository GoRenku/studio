import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { GenerationJobsDocument } from '../../client/generation-jobs.js';

export type GenerationJobEntry = GenerationJobsDocument['jobs'][number];

const CODE = 'CORE_GENERATION_JOB_RECORD_INVALID';
const ENTRY_FIELDS = new Set(['review', 'expectedRequestSha256', 'providerJobId', 'draftId']);

/**
 * Reads a `generationJobs` document. Each entry is the job it describes, or
 * null when its shape is wrong; `issues` names every shape problem.
 */
export function parseGenerationJobsDocument(document: unknown): {
  jobs: Array<GenerationJobEntry | null>;
  issues: DiagnosticIssue[];
} {
  if (!isRecord(document) || !Array.isArray(document.jobs) || document.jobs.length === 0) {
    return { jobs: [], issues: [issue('The document must be {"jobs": [...]} with at least one job.', ['jobs'])] };
  }
  const issues: DiagnosticIssue[] = Object.keys(document)
    .filter((key) => key !== 'jobs')
    .map((key) => issue(`Unknown field ${key}.`, [key]));
  const jobs = (document.jobs as unknown[]).map((entry, index) => {
    const entryIssues = entryShapeIssues(entry, ['jobs', String(index)]);
    issues.push(...entryIssues);
    return entryIssues.length === 0 ? entry as GenerationJobEntry : null;
  });
  return { jobs, issues };
}

function entryShapeIssues(entry: unknown, path: string[]): DiagnosticIssue[] {
  if (!isRecord(entry)) {
    return [issue('Each job must be an object.', path)];
  }
  return [
    ...Object.keys(entry).filter((key) => !ENTRY_FIELDS.has(key)).map((key) => issue(`Unknown field ${key}.`, [...path, key])),
    ...(isNonEmptyString(entry.review) ? [] : [issue('review must be the review document\'s Project-relative path.', [...path, 'review'])]),
    ...(isNonEmptyString(entry.expectedRequestSha256) ? [] : [issue('expectedRequestSha256 must be the requestSha256 the review was approved with.', [...path, 'expectedRequestSha256'])]),
    ...(isNonEmptyString(entry.providerJobId) ? [] : [issue('providerJobId must be the id the provider gave the job.', [...path, 'providerJobId'])]),
    ...(entry.draftId === undefined || isNonEmptyString(entry.draftId) ? [] : [issue('draftId must be the provider\'s draft id.', [...path, 'draftId'])]),
  ];
}

function issue(message: string, path: string[]): DiagnosticIssue {
  return createDiagnosticError(CODE, message, { path }, 'Write each job as {"review", "expectedRequestSha256", "providerJobId", "draftId"?}.');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
