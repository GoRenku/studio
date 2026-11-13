import fs from 'node:fs/promises';
import path from 'node:path';
import { StructuredError, createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';

/** The record the sandbox image writes beside the skills it bundles. */
export const BUNDLED_SKILLS_RELEASE_FILE_NAME = 'SKILLS_RELEASE.json';

/** Which studio-skills commit this Renku bundles, and its release tag when that commit is a release. */
export interface BundledSkillsRelease {
  commit: string;
  tag: string | null;
}

/**
 * Reads the release of the skills bundled under `RENKU_SKILLS_ROOT`. Null when
 * this Renku bundles no skills (the variable is unset, as in every local
 * install). Bundled skills always carry their release record, so a missing or
 * malformed one fails with `CORE_SKILLS_RELEASE_INVALID`.
 */
export async function readBundledSkillsRelease(
  skillsRoot: string | undefined = process.env.RENKU_SKILLS_ROOT,
): Promise<BundledSkillsRelease | null> {
  if (!skillsRoot) {
    return null;
  }
  const file = path.join(skillsRoot, BUNDLED_SKILLS_RELEASE_FILE_NAME);
  const record = await readRecord(file);
  const issues: DiagnosticIssue[] = [];
  if (typeof record.commit !== 'string' || record.commit.length === 0) {
    issues.push(issue(file, ['commit'], 'commit must be the bundled skills commit.'));
  }
  if (record.tag !== null && (typeof record.tag !== 'string' || record.tag.length === 0)) {
    issues.push(issue(file, ['tag'], 'tag must be the release tag of that commit, or null.'));
  }
  if (issues.length > 0) {
    throw invalidRelease(file, issues);
  }
  return { commit: record.commit as string, tag: record.tag as string | null };
}

async function readRecord(file: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw invalidRelease(file, [issue(file, [], `The bundled skills have no ${BUNDLED_SKILLS_RELEASE_FILE_NAME}.`)]);
    }
    throw error;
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
    suggestion: 'RENKU_SKILLS_ROOT names skills assembled by the sandbox image, which writes this record; point it at those skills or unset it.',
  });
}
