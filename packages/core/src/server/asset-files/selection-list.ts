import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  AssetFileSelectionListReport,
  AssetFileSelectionTarget,
  SelectAssetFilesInput,
} from '../../client/asset-files.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { writeSelectedAssetFileRecord } from '../database/access/selected-asset-files.js';
import { checkListItem, throwListIssues } from '../list-item-issues.js';
import { withProject } from '../project-operation.js';
import { parseAssetFileSelectionTargetText } from './owner-target-text.js';
import { assertSelectionInSession, assetFileSelectionResourceKeys } from './selection.js';
import { resolveSelectionTargetOwner, assetFileSelectionTargetKey } from './selection-targets.js';

const CODE = 'CORE_ASSET_SELECTION_LIST_INVALID';
const ENTRY_FIELDS = new Set(['target', 'assetFile']);

interface CheckedSelection {
  target: AssetFileSelectionTarget;
  targetKey: string;
  assetFileId: string;
}

/**
 * Makes every selection of an `AssetFileSelectionList`: each is checked as
 * `asset select` checks one, every issue is reported at once, and then all
 * are written together, or none.
 */
export async function selectAssetFiles(
  input: SelectAssetFilesInput & RenkuConfigPathOptions
): Promise<AssetFileSelectionListReport> {
  return withProject(input, async ({ session, projectFolder, project }) => {
    const entries = readSelectionEntries(input.document);
    const issues = [...entries.issues];
    const checked: CheckedSelection[] = [];
    for (const [index, entry] of entries.selections.entries()) {
      if (!entry) {
        continue;
      }
      const result = await checkListItem(['selections', String(index)], () => {
        const target = parseAssetFileSelectionTargetText(entry.target);
        assertSelectionInSession(session, {
          target,
          owner: resolveSelectionTargetOwner(session, target),
          assetFileId: entry.assetFile,
        });
        return { target, targetKey: assetFileSelectionTargetKey(target), assetFileId: entry.assetFile };
      });
      if (!result.ok) {
        issues.push(...result.issues);
      } else if (checked.some((selection) => selection.targetKey === result.value.targetKey)) {
        issues.push(entryIssue(`Target ${entry.target} is selected more than once.`, ['selections', String(index), 'target']));
      } else {
        checked.push(result.value);
      }
    }
    throwListIssues(CODE, 'The selection list', issues);
    const now = new Date().toISOString();
    session.db.transaction((tx) => {
      for (const selection of checked) {
        writeSelectedAssetFileRecord({ ...session, db: tx }, { targetKey: selection.targetKey, assetFileId: selection.assetFileId, now });
      }
    });
    return {
      valid: true,
      warnings: [],
      project: { ...project, projectFolder },
      selections: checked.map(({ target, assetFileId }) => ({ target, selectedAssetFileId: assetFileId })),
      resourceKeys: [...new Set(checked.flatMap(({ target }) => assetFileSelectionResourceKeys(session, target)))],
    };
  });
}

function readSelectionEntries(document: unknown): {
  selections: Array<{ target: string; assetFile: string } | null>;
  issues: DiagnosticIssue[];
} {
  if (!isRecord(document) || !Array.isArray(document.selections) || document.selections.length === 0) {
    return { selections: [], issues: [entryIssue('The list must be {"selections": [...]} with at least one selection.', ['selections'])] };
  }
  const issues: DiagnosticIssue[] = Object.keys(document)
    .filter((key) => key !== 'selections')
    .map((key) => entryIssue(`Unknown field ${key}.`, [key]));
  const selections = (document.selections as unknown[]).map((entry, index) => {
    const path = ['selections', String(index)];
    const entryIssues = isRecord(entry)
      ? [
          ...Object.keys(entry).filter((key) => !ENTRY_FIELDS.has(key)).map((key) => entryIssue(`Unknown field ${key}.`, [...path, key])),
          ...(isNonEmptyString(entry.target) ? [] : [entryIssue('target must be a selection target such as look:<id>.', [...path, 'target'])]),
          ...(isNonEmptyString(entry.assetFile) ? [] : [entryIssue('assetFile must be an Asset id.', [...path, 'assetFile'])]),
        ]
      : [entryIssue('Each selection must be an object.', path)];
    issues.push(...entryIssues);
    return entryIssues.length === 0 ? (entry as { target: string; assetFile: string }) : null;
  });
  return { selections, issues };
}

function entryIssue(message: string, path: string[]): DiagnosticIssue {
  return createDiagnosticError(CODE, message, { path }, 'Write each selection as {"target", "assetFile"}, one per target.');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
