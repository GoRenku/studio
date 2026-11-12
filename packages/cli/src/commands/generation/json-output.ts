import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** Writes a generation answer as a JSON file at `output`, resolved from the working folder, replacing a regular file there. */
export async function writeGenerationJsonOutput(output: string, value: unknown, subject: string): Promise<string> {
  const outputPath = path.resolve(output);
  const directory = path.dirname(outputPath);
  const temporaryPath = path.join(
    directory,
    `.${path.basename(outputPath)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );
  let temporaryCreated = false;
  try {
    await fs.mkdir(directory, { recursive: true });
    try {
      const stats = await fs.lstat(outputPath);
      if (!stats.isFile() || stats.isSymbolicLink()) {
        throw new Error('The output path is not a regular file.');
      }
    } catch (error) {
      if (!isNodeError(error) || error.code !== 'ENOENT') {
        throw error;
      }
    }
    const handle = await fs.open(temporaryPath, 'wx', 0o600);
    temporaryCreated = true;
    try {
      await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temporaryPath, outputPath);
    temporaryCreated = false;
    return outputPath;
  } catch (error) {
    throw new StructuredError({
      code: 'CLI166',
      message: `Could not write ${subject} output: ${output}.`,
      suggestion: error instanceof Error ? error.message : undefined,
    });
  } finally {
    if (temporaryCreated) {
      await fs.unlink(temporaryPath).catch(() => undefined);
    }
  }
}

interface NodeError extends Error {
  code?: string;
}

function isNodeError(error: unknown): error is NodeError {
  return error instanceof Error && 'code' in error;
}
