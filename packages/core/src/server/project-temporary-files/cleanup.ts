import type {
  CleanProjectTemporaryFilesInput,
  ProjectTemporaryFilesCleanupReport,
} from '../../client/project-temporary-files.js';
import { assetFiles } from '../schema/asset-files.js';
import { PROJECT_TMP_ROOT } from '../files/asset-paths.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { withProject } from '../project-operation.js';

export async function cleanProjectTemporaryFiles(
  input: CleanProjectTemporaryFilesInput
): Promise<ProjectTemporaryFilesCleanupReport> {
  return withProject(input, ({ session, files }) => {
    const report = { removedFiles: 0, removedBytes: 0 };
    try {
      const root = files.stat(PROJECT_TMP_ROOT);
      if (!root) {
        return report;
      }
      if (root.kind !== 'folder') {
        throw new ProjectDataError('CORE_PROJECT_TMP_INVALID', 'Project tmp must be a directory, not a link.');
      }
      const registered = session.db.select({ path: assetFiles.projectRelativePath }).from(assetFiles).all();
      for (const file of registered) {
        const projectRelativePath = normalizeProjectRelativePath(file.path);
        // A registered path through a symbolic link may keep its bytes inside tmp; the store refuses it before anything is removed.
        files.stat(projectRelativePath);
        if (projectRelativePath === PROJECT_TMP_ROOT || projectRelativePath.startsWith(`${PROJECT_TMP_ROOT}/`)) {
          throw new ProjectDataError(
            'CORE_PROJECT_TMP_REGISTERED_ASSET',
            `Temporary files contain registered media: ${file.path}. Cleanup was not performed.`,
            { suggestion: 'Ensure this registered file is retained outside Project tmp before retrying cleanup.' }
          );
        }
      }
      clearTemporaryFiles(files, report);
      return report;
    } catch (error) {
      if (error instanceof ProjectDataError) {
        throw error;
      }
      throw new ProjectDataError(
        'CORE_PROJECT_TMP_CLEANUP_FAILED',
        `Cleanup stopped after removing ${report.removedFiles} files (${report.removedBytes} bytes). ${error instanceof Error ? error.message : String(error)}`,
        { suggestion: 'Check file permissions and retry cleanup. Remaining files were not removed.' }
      );
    }
  });
}

function clearTemporaryFiles(files: ProjectFileStore, report: ProjectTemporaryFilesCleanupReport): void {
  for (const entry of files.list(PROJECT_TMP_ROOT, { recursive: true, symbolicLinks: 'skip' })) {
    if (entry.kind === 'file') {
      files.remove(entry.path, { recursive: false });
      report.removedFiles += 1;
      report.removedBytes += entry.size;
    }
  }
  files.remove(PROJECT_TMP_ROOT, { recursive: true });
  files.makeFolder(PROJECT_TMP_ROOT);
}
