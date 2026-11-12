import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { MediaImportList } from '../../client/generation-jobs.js';

export type MediaImportListEntry = MediaImportList['imports'][number];

const CODE = 'CORE_MEDIA_IMPORT_LIST_INVALID';
const REQUIRED_FIELDS = ['purpose', 'target', 'source'] as const;
const OPTIONAL_TEXT_FIELDS = ['title', 'summary', 'referenceName', 'castingModel', 'turns', 'job', 'receipt', 'provenance'] as const;
const ENTRY_FIELDS = new Set<string>([...REQUIRED_FIELDS, ...OPTIONAL_TEXT_FIELDS, 'select']);

/**
 * Reads a `mediaImportList` document. Each entry is the import it describes,
 * or null when its shape is wrong; `issues` names every shape problem.
 */
export function parseMediaImportList(document: unknown): {
  imports: Array<MediaImportListEntry | null>;
  issues: DiagnosticIssue[];
} {
  if (!isRecord(document) || !Array.isArray(document.imports) || document.imports.length === 0) {
    return { imports: [], issues: [issue('The list must be {"imports": [...]} with at least one import.', ['imports'])] };
  }
  const issues: DiagnosticIssue[] = Object.keys(document)
    .filter((key) => key !== 'imports')
    .map((key) => issue(`Unknown field ${key}.`, [key]));
  const imports = (document.imports as unknown[]).map((entry, index) => {
    const entryIssues = entryShapeIssues(entry, ['imports', String(index)]);
    issues.push(...entryIssues);
    return entryIssues.length === 0 ? entry as MediaImportListEntry : null;
  });
  return { imports, issues };
}

function entryShapeIssues(entry: unknown, path: string[]): DiagnosticIssue[] {
  if (!isRecord(entry)) {
    return [issue('Each import must be an object.', path)];
  }
  return [
    ...Object.keys(entry).filter((key) => !ENTRY_FIELDS.has(key)).map((key) => issue(`Unknown field ${key}.`, [...path, key])),
    ...REQUIRED_FIELDS.filter((field) => !isNonEmptyString(entry[field]))
      .map((field) => issue(`${field} must be a non-empty string.`, [...path, field])),
    ...OPTIONAL_TEXT_FIELDS.filter((field) => entry[field] !== undefined && !isNonEmptyString(entry[field]))
      .map((field) => issue(`${field} must be a non-empty string.`, [...path, field])),
    ...(entry.select === undefined || typeof entry.select === 'boolean' ? [] : [issue('select must be true or false.', [...path, 'select'])]),
    ...((entry.job === undefined) === (entry.receipt === undefined) ? [] : [issue('job and receipt go together: the recorded job and the receipt file of its provider reply.', [...path, entry.job === undefined ? 'job' : 'receipt'])]),
  ];
}

function issue(message: string, path: string[]): DiagnosticIssue {
  return createDiagnosticError(
    CODE,
    message,
    { path },
    'Write each import as {"purpose", "target", "source", "title"?, "summary"?, "referenceName"?, "select"?, "castingModel"?, "turns"?, "job"?, "receipt"?, "provenance"?}.',
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
