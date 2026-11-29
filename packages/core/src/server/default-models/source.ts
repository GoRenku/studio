import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { AccountStateStore } from '../account-state/account-state-store.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { SKILL_FILE_REFERENCE_PREFIX } from '../skills/skill-file-reference.js';

/**
 * The pointer document names the Skill's Default Model List that Renku reads
 * in place. It never holds list contents.
 */
const DEFAULT_MODEL_LIST_SOURCE_DOCUMENT = 'defaultModelListSource' as const;
const DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION = 1 as const;

interface DefaultModelListSource {
  formatVersion: typeof DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION;
  file: string;
}

/** The linked list file, an absolute path or a `skill:` reference, or null before any agent linked one. */
export async function readDefaultModelListSource(options: RenkuConfigPathOptions = {}): Promise<string | null> {
  const account = currentCoreHost().account(options);
  const sourcePath = account.documentLocation(DEFAULT_MODEL_LIST_SOURCE_DOCUMENT);
  const contents = await readSourceContents(account);
  if (contents === null) {
    return null;
  }
  const source = parseSource(contents);
  if (source === null) {
    throw new StructuredError({
      code: 'DEFAULT_MODELS002',
      message: `${sourcePath} does not name a Default Model List file.`,
      suggestion: 'Link the Skill\'s Default Model List again: renku generation default-models link --file <media-producer>/references/default-models.json.',
    });
  }
  return source.file;
}

async function readSourceContents(account: AccountStateStore): Promise<string | null> {
  try {
    return await account.readDocument(DEFAULT_MODEL_LIST_SOURCE_DOCUMENT);
  } catch (error) {
    throw sourceError(account.documentLocation(DEFAULT_MODEL_LIST_SOURCE_DOCUMENT), 'read', error);
  }
}

/** Replaces malformed pointers on an explicit link; reports whether the pointer changed. */
export async function writeDefaultModelListSource(file: string, options: RenkuConfigPathOptions = {}): Promise<boolean> {
  const account = currentCoreHost().account(options);
  const contents = await readSourceContents(account);
  if (contents !== null && parseSource(contents)?.file === file) {
    return false;
  }
  const source: DefaultModelListSource = { formatVersion: DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION, file };
  try {
    await account.writeDocument(DEFAULT_MODEL_LIST_SOURCE_DOCUMENT, `${JSON.stringify(source, null, 2)}\n`);
    return true;
  } catch (error) {
    throw sourceError(account.documentLocation(DEFAULT_MODEL_LIST_SOURCE_DOCUMENT), 'write', error);
  }
}

function parseSource(contents: string): DefaultModelListSource | null {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    value = null;
  }
  if (
    typeof value !== 'object' || value === null
    || !('formatVersion' in value) || value.formatVersion !== DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION
    || !('file' in value) || typeof value.file !== 'string'
    || !(path.isAbsolute(value.file) || value.file.startsWith(SKILL_FILE_REFERENCE_PREFIX))
  ) {
    return null;
  }
  return { formatVersion: DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION, file: value.file };
}

function sourceError(sourcePath: string, operation: 'read' | 'write', error: unknown): StructuredError {
  return new StructuredError({
    code: 'DEFAULT_MODELS002',
    message: `Cannot ${operation} ${sourcePath}: ${error instanceof Error ? error.message : String(error)}`,
    suggestion: 'Check that the Renku state directory is writable, then link the Default Model List again.',
  });
}
