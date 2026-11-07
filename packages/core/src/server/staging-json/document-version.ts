import { ProjectDataError } from '../project-data-error.js';

/**
 * Returns the version a write will store, or fails when the caller's
 * `expectedVersion` is not the stored version. `null` means "no document yet".
 */
export function nextDocumentVersion(input: {
  current: number | null;
  expected: number | null;
  code: string;
  documentName: string;
  suggestion: string;
}): number {
  if (input.current !== input.expected) {
    const current = input.current === null ? 'none' : String(input.current);
    const expected = input.expected === null ? 'new' : String(input.expected);
    throw new ProjectDataError(
      input.code,
      `The ${input.documentName} changed since it was read: expected version ${expected}, current version ${current}.`,
      { suggestion: input.suggestion }
    );
  }
  return (input.current ?? 0) + 1;
}
