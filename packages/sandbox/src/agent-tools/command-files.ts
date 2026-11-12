import fs from 'node:fs/promises';
import path from 'node:path';
import type { ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

/** Total size of the inline files one renku_command batch may write. */
export const COMMAND_FILES_LIMIT_BYTES = 5 * 1024 ** 2;

/**
 * Checks a batch's inline files before any command runs: UTF-8 text at
 * project-relative paths under tmp/ only, 5 MB in total.
 */
export function checkBatchFiles(filesByCommand: readonly Readonly<Record<string, string>>[]): void {
  const total = filesByCommand.flatMap((files) => Object.values(files)).reduce((sum, text) => sum + Buffer.byteLength(text, 'utf8'), 0);
  if (total > COMMAND_FILES_LIMIT_BYTES) {
    throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', `Inline files total ${total} bytes; the limit is 5 MB for the whole batch.`, 'Upload large files with renku_upload instead.');
  }
  for (const files of filesByCommand) {
    Object.keys(files).forEach(requireTemporaryPath);
  }
}

/** Writes one command's inline files into its project, just before the command runs. */
export async function writeCommandFiles(project: ToolProject, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [relativePath, text] of Object.entries(files)) {
    const target = path.join(project.projectFolder, requireTemporaryPath(relativePath));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text, 'utf8');
  }
}

/** The normalized path, when it names a file under the project's tmp/ folder. */
function requireTemporaryPath(relativePath: string): string {
  const normalized = path.posix.normalize(relativePath);
  if (path.posix.isAbsolute(relativePath) || relativePath.includes('\\') || !normalized.startsWith('tmp/') || normalized.endsWith('/')) {
    throw sandboxError('SANDBOX_COMMAND_FILE_OUTSIDE_TMP', `${relativePath} is not under the project's tmp/ folder.`, 'Write inline files to project-relative paths such as tmp/operations/cast-operations.json.');
  }
  return normalized;
}
