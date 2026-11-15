import path from 'node:path';
import { validateProjectFilePath, type ProjectFileStore, type ProjectRelativePath } from '@gorenku/studio-core/server';
import type { CommandFiles } from '@gorenku/studio-cli/runtime-composition';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** Total size of the inline files one renku_command batch may write. */
export const COMMAND_FILES_LIMIT_BYTES = 5 * 1024 ** 2;

/** The normalized path, when it names a file under the Project's tmp/ folder. */
export function requireTemporaryPath(relativePath: string): ProjectRelativePath {
  const normalized = path.posix.normalize(relativePath);
  if (path.posix.isAbsolute(relativePath) || relativePath.includes('\\') || !normalized.startsWith('tmp/') || normalized.endsWith('/')) {
    throw new StructuredError({
      code: 'CLOUD_COMMAND_FILE_OUTSIDE_TMP',
      message: `${relativePath} is not under the project's tmp/ folder.`,
      suggestion: 'Write inline files to project-relative paths such as tmp/operations/cast-operations.json.',
    });
  }
  return normalized as ProjectRelativePath;
}

/**
 * Checks a batch's inline files before any command runs: UTF-8 text at
 * Project paths under tmp/ only, 5 MB in total.
 */
export function checkBatchFiles(filesByCommand: readonly Readonly<Record<string, string>>[]): void {
  const total = filesByCommand.flatMap((files) => Object.values(files)).reduce((sum, text) => sum + new TextEncoder().encode(text).length, 0);
  if (total > COMMAND_FILES_LIMIT_BYTES) {
    throw new StructuredError({
      code: 'CLOUD_COMMAND_INPUT_INVALID',
      message: `Inline files total ${total} bytes; the limit is 5 MB for the whole batch.`,
      suggestion: 'Upload large files with renku_upload instead.',
    });
  }
  for (const files of filesByCommand) {
    Object.keys(files).forEach(requireTemporaryPath);
  }
}

/** Writes one command's inline files into its Project, just before the command runs. */
export async function writeCommandFiles(files: Pick<ProjectFileStore, 'writeText'>, inline: Readonly<Record<string, string>>): Promise<void> {
  for (const [relativePath, text] of Object.entries(inline)) {
    await files.writeText(requireTemporaryPath(relativePath), text);
  }
}

/** A Project path a command names, read the way the renku program reads one from the Project's own folder. */
export function commandProjectPath(file: string): ProjectRelativePath {
  const projectPath = path.posix.normalize(file).replace(/^\.\//, '') as ProjectRelativePath;
  validateProjectFilePath(projectPath);
  return projectPath;
}

/**
 * The documents a command running in the cloud reads and writes by path, and
 * the files it brings in, such as an uploaded FDX to import: Project files,
 * named by Project paths, as when the renku program runs in the Project's
 * folder.
 */
export function projectCommandFiles(files: Pick<ProjectFileStore, 'readBytes' | 'writeText'>): CommandFiles {
  return {
    source: (file) => ({ sourceProjectPath: commandProjectPath(file) }),
    readBytes: async (file) => await files.readBytes(commandProjectPath(file)),
    writeText: async (file, text) => {
      const projectPath = commandProjectPath(file);
      await files.writeText(projectPath, text);
      return projectPath;
    },
  };
}
