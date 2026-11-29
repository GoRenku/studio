import {
  createDiagnosticError,
  isStructuredError,
  type DiagnosticIssue,
  type StructuredError,
} from '@gorenku/studio-diagnostics';
import { ProjectDataError } from './project-data-error.js';

/** One list item's checks: the checked value, or the issues found at the item's path. */
export type ListItemCheck<T> =
  | { ok: true; value: T }
  | { ok: false; issues: DiagnosticIssue[] };

/**
 * Runs one item's checks for a list command, turning a structured failure
 * into issues at the item's path, so the command can report every item's
 * problems before it writes anything.
 */
export async function checkListItem<T>(
  path: readonly string[],
  check: () => T | Promise<T>,
): Promise<ListItemCheck<T>> {
  try {
    return { ok: true, value: await check() };
  } catch (error) {
    if (!isStructuredError(error)) {
      throw error;
    }
    return { ok: false, issues: issuesAtPath(error, path) };
  }
}

/** Fails with every list issue at once under `code`, or returns when there are none. */
export function throwListIssues(code: string, subject: string, issues: DiagnosticIssue[]): void {
  if (issues.length === 0) {
    return;
  }
  throw new ProjectDataError(code, `${subject} has ${issues.length === 1 ? 'an issue' : `${issues.length} issues`}; nothing was written.`, {
    issues,
    suggestion: 'Fix every reported item and send the whole list again.',
  });
}

function issuesAtPath(error: StructuredError, path: readonly string[]): DiagnosticIssue[] {
  if (error.issues.length === 0) {
    return [createDiagnosticError(error.code, error.message, { path: [...path] }, error.suggestion)];
  }
  return error.issues.map((issue) => ({
    ...issue,
    location: { ...issue.location, path: [...path, ...issue.location.path] },
  }));
}
