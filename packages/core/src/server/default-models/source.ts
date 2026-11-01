import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { resolveRenkuStateDir, type RenkuConfigPathOptions } from '../config/paths.js';

/**
 * The pointer file names the Skill's Default Model List that Renku reads in
 * place. It never holds list contents.
 */
const DEFAULT_MODEL_LIST_SOURCE_FILE_NAME = 'default-model-list-source.json' as const;
const DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION = 1 as const;

interface DefaultModelListSource {
  formatVersion: typeof DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION;
  file: string;
}

function resolveSourcePath(options: RenkuConfigPathOptions): string {
  return path.join(resolveRenkuStateDir(options), DEFAULT_MODEL_LIST_SOURCE_FILE_NAME);
}

/** The linked list file, or null before any agent linked one. */
export async function readDefaultModelListSource(options: RenkuConfigPathOptions = {}): Promise<string | null> {
  const sourcePath = resolveSourcePath(options);
  const contents = await readSourceContents(sourcePath);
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

async function readSourceContents(sourcePath: string): Promise<string | null> {
  try {
    return await fs.readFile(sourcePath, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) {
      return null;
    }
    throw sourceError(sourcePath, 'read', error);
  }
}

/** Replaces malformed pointers on an explicit link; reports whether the pointer changed. */
export async function writeDefaultModelListSource(file: string, options: RenkuConfigPathOptions = {}): Promise<boolean> {
  const sourcePath = resolveSourcePath(options);
  const contents = await readSourceContents(sourcePath);
  if (contents !== null && parseSource(contents)?.file === file) {
    return false;
  }
  const temporaryPath = `${sourcePath}.${randomUUID()}.tmp`;
  const source: DefaultModelListSource = { formatVersion: DEFAULT_MODEL_LIST_SOURCE_FORMAT_VERSION, file };
  try {
    await fs.mkdir(path.dirname(sourcePath), { recursive: true });
    await fs.writeFile(temporaryPath, `${JSON.stringify(source, null, 2)}\n`, { flag: 'wx' });
    await fs.rename(temporaryPath, sourcePath);
    return true;
  } catch (error) {
    throw sourceError(sourcePath, 'write', error);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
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
    || !('file' in value) || typeof value.file !== 'string' || !path.isAbsolute(value.file)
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

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
