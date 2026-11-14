import {
  createDiagnosticWarning,
  isStructuredError,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '../../../client/index.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import { retainScreenplaySupportingMaterial } from './commands.js';
import {
  supportingMaterialInvalidSource,
  writeScreenplaySupportingMaterialSource,
  type ScreenplaySupportingMaterialSource,
} from './source.js';

export interface UploadScreenplaySupportingMaterialInput {
  projectName: string;
  homeDir?: string;
  fileName: string;
  contents: ArrayBuffer;
}

export async function uploadScreenplaySupportingMaterial(input: UploadScreenplaySupportingMaterialInput) {
  if (!input.fileName.trim() || ['.', '..'].includes(input.fileName) || /[/\\\0]/.test(input.fileName)) {
    throw supportingMaterialInvalidSource('Choose a file with a valid filename, without a directory path.');
  }
  let handle: Awaited<ReturnType<typeof openProjectSession>> | undefined;
  let source: ScreenplaySupportingMaterialSource | undefined;
  try {
    handle = await openProjectSession({ projectName: input.projectName, homeDir: input.homeDir });
    const { projectFolder, session, files } = handle;
    source = await writeScreenplaySupportingMaterialSource(files, input.fileName, new Uint8Array(input.contents));
    const report = retainScreenplaySupportingMaterial({ session, projectFolder, files, source });
    const cleanupWarning = removeTemporaryUpload(files, source.stagedSourcePath);
    if (cleanupWarning) {
      report.warnings.push(cleanupWarning);
    }
    return report;
  } catch (error) {
    if (handle && source) {
      removeTemporaryUpload(handle.files, source.stagedSourcePath);
    }
    if (isStructuredError(error)) {
      throw error;
    }
    throw new ProjectDataError('SCREENPLAY_SUPPORTING_MATERIAL_UPLOAD_FAILED', 'The supporting file could not be uploaded.', {
      suggestion: 'Check the filename, available disk space, and filesystem permissions before retrying.',
    });
  } finally {
    handle?.session.close();
  }
}

function removeTemporaryUpload(files: ProjectFileStore, projectRelativePath: ProjectRelativePath): DiagnosticIssue | null {
  try {
    files.remove(projectRelativePath, { recursive: false });
    return null;
  } catch {
    return createDiagnosticWarning(
      'SCREENPLAY_SUPPORTING_MATERIAL_UPLOAD_CLEANUP_FAILED',
      'The supporting material was imported, but its temporary upload files could not be removed.',
      { filePath: projectRelativePath, path: ['supportingMaterial', 'upload'] },
      'Remove the temporary upload files manually if they remain after Studio exits.',
    );
  }
}
