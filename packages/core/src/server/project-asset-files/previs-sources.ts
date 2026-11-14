import path from 'node:path';
import { createHash } from 'node:crypto';
import type { ProjectRelativePath } from '../../client/index.js';
import { normalizeProjectRelativePath, joinProjectRelativePath } from '../files/project-relative-paths.js';
import { ProjectDataError } from '../project-data-error.js';
import { projectFileExists } from '../project-files/project-file-errors.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { assertDurableProjectDirectory } from './path-guards.js';
import type { ProjectAssetFileWriteSet } from './types.js';

export function inspectPrevisSource(files: ProjectFileStore, sourceDirectory: string) {
  try {
    const root = normalizeProjectRelativePath(sourceDirectory);
    if (files.stat(root)?.kind !== 'folder') {
      throw new ProjectDataError('CORE_PREVIS_SOURCE_INVALID', `Previs source must be a Project folder: ${root}.`);
    }
    const sourceFiles: Array<{ relativePath: string; projectRelativePath: ProjectRelativePath; hash: string }> = [];
    const digest = createHash('sha256');
    function visit(directory: ProjectRelativePath, relativeDirectory: string) {
      const entries = files.list(directory, { recursive: false })
        .map((entry) => ({ ...entry, name: path.posix.basename(entry.path) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const relativePath = path.posix.join(relativeDirectory, entry.name);
        if (entry.kind === 'folder') {
          visit(entry.path, relativePath);
        }
        else {
          const hash = files.fingerprint(entry.path);
          digest.update(JSON.stringify([relativePath, hash]));
          sourceFiles.push({ relativePath, projectRelativePath: entry.path, hash });
        }
      }
    }
    visit(root, '');
    if (sourceFiles.length === 0) {
      throw new ProjectDataError('CORE_PREVIS_SOURCE_INVALID', 'Previs source snapshot is empty.');
    }
    return { files: sourceFiles, hash: digest.digest('hex') };
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('CORE_PREVIS_SOURCE_INVALID', `Cannot read Previs source: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function copyPrevisSource(input: {
  files: ProjectFileStore;
  destination: string;
  source: ReturnType<typeof inspectPrevisSource>;
  writeSet: ProjectAssetFileWriteSet;
}) {
  const root = normalizeProjectRelativePath(input.destination);
  assertDurableProjectDirectory(root);
  if (input.files.exists(root)) {
    throw projectFileExists(root);
  }
  input.files.makeFolder(root);
  try {
    for (const file of input.source.files) {
      const destination = joinProjectRelativePath(input.destination, file.relativePath);
      input.files.copy(file.projectRelativePath, destination);
      input.writeSet.recordCreatedFile(destination);
      if (input.files.fingerprint(destination) !== file.hash) {
        throw new ProjectDataError('CORE_PREVIS_SOURCE_CHANGED', 'Source changed during registration. Retry with a stable snapshot.');
      }
    }
  } catch (error) {
    input.files.remove(root, { recursive: true });
    throw error;
  }
}
