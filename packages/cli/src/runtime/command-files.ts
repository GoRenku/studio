import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ProjectFileSource } from '@gorenku/studio-core/server';

/**
 * The documents a command reads and writes by the path an argument names:
 * --file, --receipt and --provenance documents, and --output answers; and
 * the files a command brings into its Project, such as an FDX to import. The
 * renku program reads and writes them on this computer, relative to its
 * working folder; a runtime that runs commands elsewhere, such as Renku
 * Cloud, where those paths name Project files, passes its own.
 */
export interface CommandFiles {
  readBytes(file: string): Promise<Uint8Array>;
  /** Writes the document whole and answers the path the command reports for it. */
  writeText(file: string, text: string): Promise<string>;
  /** Where a file the command brings into its Project comes from, for Core to copy it in. */
  source(file: string): ProjectFileSource;
}

/** This computer's files, relative to the working folder; an --output document replaces a regular file whole. */
export const LOCAL_COMMAND_FILES: CommandFiles = {
  source(file) {
    return { sourcePath: file };
  },
  async readBytes(file) {
    return await fs.readFile(file);
  },
  async writeText(file, text) {
    const outputPath = path.resolve(file);
    const directory = path.dirname(outputPath);
    const temporaryPath = path.join(directory, `.${path.basename(outputPath)}.${process.pid}.${crypto.randomUUID()}.tmp`);
    let temporaryCreated = false;
    try {
      await fs.mkdir(directory, { recursive: true });
      await assertReplaceableFile(outputPath);
      const handle = await fs.open(temporaryPath, 'wx', 0o600);
      temporaryCreated = true;
      try {
        await handle.writeFile(text, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temporaryPath, outputPath);
      temporaryCreated = false;
      return outputPath;
    } finally {
      if (temporaryCreated) {
        await fs.unlink(temporaryPath).catch(() => undefined);
      }
    }
  },
};

const runFiles = new AsyncLocalStorage<CommandFiles>();

/** Runs one command with the files its runtime passed. */
export function runWithCommandFiles<T>(files: CommandFiles, work: () => Promise<T>): Promise<T> {
  return runFiles.run(files, work);
}

/** The files of the command that is running now; this computer's when its runtime passed none. */
export function currentCommandFiles(): CommandFiles {
  return runFiles.getStore() ?? LOCAL_COMMAND_FILES;
}

/** A command's text document, read as UTF-8. */
export async function readCommandText(file: string): Promise<string> {
  return new TextDecoder().decode(await currentCommandFiles().readBytes(file));
}

/** An output may replace a regular file, never a folder or a link. */
async function assertReplaceableFile(outputPath: string): Promise<void> {
  try {
    const stats = await fs.lstat(outputPath);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error('The output path is not a regular file.');
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }
}
