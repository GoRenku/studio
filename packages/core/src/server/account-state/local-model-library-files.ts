import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { libraryError, MEDIA_MODEL_LIBRARY_MAX_BYTES } from '../media-model-library/document.js';

/*
 * The personal media model library's documents on this computer: private to
 * the person (folders 0700, files 0600), never reached through a symbolic
 * link, at most 1 MiB, replaced atomically, and locked while one is updated.
 */

/** The file's bytes, or null when there is none. */
export async function readModelLibraryFile(filePath: string): Promise<Buffer | null> {
  await assertSafePath(filePath);
  let handle;
  try {
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return null;
    }
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile() || stats.size > MEDIA_MODEL_LIBRARY_MAX_BYTES) {
      throw libraryError('CORE_MEDIA_MODEL_LIBRARY_INVALID', 'Media model document must be a regular file no larger than 1 MiB.');
    }
    const bytes = Buffer.alloc(MEDIA_MODEL_LIBRARY_MAX_BYTES + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    if (offset > MEDIA_MODEL_LIBRARY_MAX_BYTES) {
      throw libraryError('CORE_MEDIA_MODEL_LIBRARY_INVALID', 'Media model document exceeds 1 MiB.');
    }
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

export async function writeModelLibraryFile(filePath: string, text: string): Promise<void> {
  await prepareFolder(filePath);
  await atomicWrite(filePath, text);
}

/** Replaces the file with what `update` returns for its current bytes, holding the file's lock meanwhile. */
export async function updateModelLibraryFile(
  filePath: string,
  update: (current: Buffer | null) => string
): Promise<string> {
  await prepareFolder(filePath);
  const lockPath = `${filePath}.lock`;
  await assertSafePath(lockPath);
  const lock = await acquireLock(lockPath);
  try {
    const text = update(await readModelLibraryFile(filePath));
    await atomicWrite(filePath, text);
    return text;
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}

export async function removeModelLibraryFile(filePath: string): Promise<void> {
  await assertSafePath(filePath);
  await fs.rm(filePath, { force: true });
}

async function prepareFolder(filePath: string): Promise<void> {
  await assertSafePath(filePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await assertSafePath(filePath);
}

// Check from the configured root upward as well, so symlinked ancestors cannot
// redirect durable user content. OS-owned ancestors (for example /tmp on macOS)
// are resolved before callers choose an isolated home directory.
async function assertSafePath(filePath: string, directory = false): Promise<void> {
  const parent = path.dirname(filePath);
  if (parent !== filePath) {
    await assertSafePath(parent, true);
  }
  try {
    const stats = await fs.lstat(filePath);
    if (stats.isSymbolicLink() || (directory ? !stats.isDirectory() : !stats.isFile())) {
      throw libraryError('CORE_MEDIA_MODEL_LIBRARY_PATH_INVALID', `Unsafe media model library path: ${filePath}.`);
    }
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) {
      throw error;
    }
  }
}

async function acquireLock(lockPath: string) {
  try {
    return await fs.open(lockPath, 'wx', 0o600);
  } catch (error) {
    if (!hasCode(error, 'EEXIST')) {
      throw error;
    }
    throw libraryError('CORE_MEDIA_MODEL_LIBRARY_BUSY', 'The personal media model library has an active write lock.',
      `Retry after the writer finishes. For a stale lock, verify no writer remains before manually removing ${lockPath}.`);
  }
}

async function atomicWrite(filePath: string, contents: string): Promise<void> {
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
  const handle = await fs.open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await assertSafePath(filePath);
    await fs.rename(temporary, filePath);
  } finally {
    await fs.unlink(temporary).catch((error: unknown) => {
      if (!hasCode(error, 'ENOENT')) {
        throw error;
      }
    });
  }
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}
