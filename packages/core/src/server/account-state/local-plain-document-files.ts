import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { accountDocumentNotAFile } from './account-state-errors.js';

/** The document file's text, or null when there is none; anything but a regular file at its path is refused. */
export async function readPlainDocumentFile(filePath: string): Promise<string | null> {
  let isFile: boolean;
  try {
    isFile = (await fs.stat(filePath)).isFile();
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
  if (!isFile) {
    throw accountDocumentNotAFile(filePath);
  }
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

/** Replaces the document file whole: the text goes to a file beside it, which replaces it by rename. */
export async function writePlainDocumentFile(filePath: string, text: string): Promise<void> {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(temporaryPath, text, { encoding: 'utf8', flag: 'wx' });
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

export async function removePlainDocumentFile(filePath: string): Promise<void> {
  await fs.rm(filePath, { force: true });
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
