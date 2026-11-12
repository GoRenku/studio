import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ImportShotPlanReferenceInput, ShotPlanReferenceImportList } from '../../client/shot-plan-assets.js';

type ShotPlanReferenceListEntry = ShotPlanReferenceImportList['references'][number];

/** One reference of the list, in the shape the single import takes. */
export type ShotPlanReferenceImport = Pick<
  ImportShotPlanReferenceInput,
  'sourceProjectRelativePath' | 'mediaKind' | 'title' | 'summary' | 'previsRevisionId'
>;

const CODE = 'CORE_SHOT_PLAN_REFERENCE_LIST_INVALID';
const ENTRY_FIELDS = new Set<string>(['source', 'mediaKind', 'title', 'summary', 'previsRevision']);
const MEDIA_KINDS = new Set<string>(['image', 'video', 'audio']);

/**
 * Reads a `ShotPlanReferenceImportList`. Each entry is either its reference
 * or null when its shape is wrong; `issues` names every shape problem.
 */
export function parseShotPlanReferenceImportList(document: unknown): {
  references: Array<ShotPlanReferenceImport | null>;
  issues: DiagnosticIssue[];
} {
  if (!isRecord(document) || !Array.isArray(document.references) || document.references.length === 0) {
    return {
      references: [],
      issues: [issue('The list must be {"references": [...]} with at least one reference.', ['references'])],
    };
  }
  const issues: DiagnosticIssue[] = Object.keys(document)
    .filter((key) => key !== 'references')
    .map((key) => issue(`Unknown field ${key}.`, [key]));
  const references = (document.references as unknown[]).map((entry, index) => {
    const entryIssues = entryShapeIssues(entry, ['references', String(index)]);
    issues.push(...entryIssues);
    return entryIssues.length === 0 ? toReferenceImport(entry as ShotPlanReferenceListEntry) : null;
  });
  return { references, issues };
}

function entryShapeIssues(entry: unknown, path: string[]): DiagnosticIssue[] {
  if (!isRecord(entry)) {
    return [issue('Each reference must be an object.', path)];
  }
  return [
    ...Object.keys(entry).filter((key) => !ENTRY_FIELDS.has(key)).map((key) => issue(`Unknown field ${key}.`, [...path, key])),
    ...(isNonEmptyString(entry.source) ? [] : [issue('source must be a project-relative path.', [...path, 'source'])]),
    ...(typeof entry.mediaKind === 'string' && MEDIA_KINDS.has(entry.mediaKind) ? [] : [issue('mediaKind must be image, video or audio.', [...path, 'mediaKind'])]),
    ...(isNonEmptyString(entry.title) ? [] : [issue('title must be a non-empty string.', [...path, 'title'])]),
    ...(entry.summary === undefined || typeof entry.summary === 'string' ? [] : [issue('summary must be a string.', [...path, 'summary'])]),
    ...(entry.previsRevision === undefined || isNonEmptyString(entry.previsRevision) ? [] : [issue('previsRevision must be a Previs revision id.', [...path, 'previsRevision'])]),
  ];
}

function toReferenceImport(entry: ShotPlanReferenceListEntry): ShotPlanReferenceImport {
  return {
    sourceProjectRelativePath: entry.source,
    mediaKind: entry.mediaKind,
    title: entry.title,
    ...(entry.summary !== undefined ? { summary: entry.summary } : {}),
    ...(entry.previsRevision !== undefined ? { previsRevisionId: entry.previsRevision } : {}),
  };
}

function issue(message: string, path: string[]): DiagnosticIssue {
  return createDiagnosticError(CODE, message, { path }, 'Write each reference as {"source", "mediaKind", "title", "summary"?, "previsRevision"?}.');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
