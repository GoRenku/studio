import fs from 'node:fs/promises';
import path from 'node:path';
import type { ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

/** Total size of the inline files one renku_command may write. */
export const COMMAND_FILES_LIMIT_BYTES = 5 * 1024 ** 2;

/** Writes renku_command's inline files: UTF-8 text at project-relative paths under tmp/ only. */
export async function writeCommandFiles(project: ToolProject, files: Readonly<Record<string, string>>): Promise<void> {
  const total = Object.values(files).reduce((sum, text) => sum + Buffer.byteLength(text, 'utf8'), 0);
  if (total > COMMAND_FILES_LIMIT_BYTES) {
    throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', `Inline files total ${total} bytes; the limit is 5 MB.`, 'Upload large files with renku_upload instead.');
  }
  const targets = Object.entries(files).map(([relativePath, text]) => ({ target: requireTemporaryPath(project, relativePath), text }));
  for (const { target, text } of targets) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text, 'utf8');
  }
}

function requireTemporaryPath(project: ToolProject, relativePath: string): string {
  const normalized = path.posix.normalize(relativePath);
  const target = path.resolve(project.projectFolder, normalized);
  const temporaryRoot = path.join(project.projectFolder, 'tmp');
  if (path.posix.isAbsolute(relativePath) || relativePath.includes('\\') || normalized.startsWith('..') || !target.startsWith(`${temporaryRoot}${path.sep}`)) {
    throw sandboxError('SANDBOX_COMMAND_FILE_OUTSIDE_TMP', `${relativePath} is not under the project's tmp/ folder.`, 'Write inline files to project-relative paths such as tmp/operations/cast-operations.json.');
  }
  return target;
}
