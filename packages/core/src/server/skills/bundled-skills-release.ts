import { StructuredError, createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { currentCoreHost } from '../core-host/core-host.js';

/** The record written beside the Skills a Renku ships, naming the studio-skills commit they came from. */
export const BUNDLED_SKILLS_RELEASE_FILE_NAME = 'SKILLS_RELEASE.json';

/** A studio-skills release tag. */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/**
 * Which studio-skills commit this Renku bundles, its release tag when that
 * commit is a release, and the two plugin releases Renku Cloud compares an
 * installed Renku Cloud plugin against.
 */
export interface BundledSkillsRelease {
  commit: string;
  tag: string | null;
  /** The newest vX.Y.Z release tag merged into the bundled commit; null when there is none. */
  latestRelease: string | null;
  /** The oldest release that still works with this Renku, as studio-skills marks it at release; null when none is marked. */
  requiredRelease: string | null;
}

/**
 * Reads the release of the Skills that ship with this Renku. Null when it
 * ships no Skills, as in every local install. Shipped Skills always carry
 * their release record, so a missing or malformed one fails with
 * `CORE_SKILLS_RELEASE_INVALID`.
 */
export async function readBundledSkillsRelease(): Promise<BundledSkillsRelease | null> {
  const productFiles = currentCoreHost().productFiles;
  if (!productFiles.ships('skills')) {
    return null;
  }
  const file = productFiles.location('skills', BUNDLED_SKILLS_RELEASE_FILE_NAME);
  return parseBundledSkillsRelease(await productFiles.readText('skills', BUNDLED_SKILLS_RELEASE_FILE_NAME), file);
}

/**
 * The release record from the text of `file`, null when the file is missing.
 * Fails with `CORE_SKILLS_RELEASE_INVALID`, listing every invalid field.
 */
export function parseBundledSkillsRelease(text: string | null, file: string): BundledSkillsRelease {
  const record = parseRecord(text, file);
  const issues: DiagnosticIssue[] = [];
  if (typeof record.commit !== 'string' || record.commit.length === 0) {
    issues.push(issue(file, ['commit'], 'commit must be the bundled skills commit.'));
  }
  if (record.tag !== null && (typeof record.tag !== 'string' || record.tag.length === 0)) {
    issues.push(issue(file, ['tag'], 'tag must be the release tag of that commit, or null.'));
  }
  if (!isReleaseTagOrNull(record.latestRelease)) {
    issues.push(issue(file, ['latestRelease'], 'latestRelease must be the newest vX.Y.Z release tag merged into that commit, or null.'));
  }
  if (!isReleaseTagOrNull(record.requiredRelease)) {
    issues.push(issue(file, ['requiredRelease'], 'requiredRelease must be a vX.Y.Z release tag, or null.'));
  } else if (record.requiredRelease !== null && record.latestRelease === null) {
    issues.push(issue(file, ['requiredRelease'], 'requiredRelease needs a latestRelease: a required release is itself a release.'));
  }
  if (issues.length > 0) {
    throw invalidRelease(file, issues);
  }
  return {
    commit: record.commit as string,
    tag: record.tag as string | null,
    latestRelease: record.latestRelease as string | null,
    requiredRelease: record.requiredRelease as string | null,
  };
}

function isReleaseTagOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'string' && RELEASE_TAG.test(value));
}

function parseRecord(text: string | null, file: string): Record<string, unknown> {
  if (text === null) {
    throw invalidRelease(file, [issue(file, [], `The bundled skills have no ${BUNDLED_SKILLS_RELEASE_FILE_NAME}.`)]);
  }
  try {
    const record: unknown = JSON.parse(text);
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      return record as Record<string, unknown>;
    }
  } catch {
    // Reported below with the other shapes that are not an object.
  }
  throw invalidRelease(file, [issue(file, [], `${BUNDLED_SKILLS_RELEASE_FILE_NAME} must be a JSON object.`)]);
}

function issue(file: string, fieldPath: string[], message: string): DiagnosticIssue {
  return createDiagnosticError('CORE_SKILLS_RELEASE_INVALID', message, { filePath: file, path: fieldPath });
}

function invalidRelease(file: string, issues: DiagnosticIssue[]): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILLS_RELEASE_INVALID',
    message: `The bundled skills' release record ${file} is missing or invalid.`,
    issues,
    suggestion: 'RENKU_SKILLS_ROOT names a copy of the Skills with this record beside them; point it at such a copy or unset it.',
  });
}
