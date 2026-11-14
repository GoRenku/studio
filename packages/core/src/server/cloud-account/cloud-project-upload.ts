import { StructuredError } from '@gorenku/studio-diagnostics';
import { CloudStorageClient } from '../cloud-saves/cloud-storage-client.js';
import { FileHashCache } from '../cloud-saves/file-hashes.js';
import { listProjectFileEntries } from '../cloud-saves/project-folder-scan.js';
import { writeProjectSave } from '../cloud-saves/project-save-writer.js';
import { emptyProjectSaveState } from '../cloud-saves/saved-file-list.js';
import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../config/index.js';
import { resolveProjectDatabasePath, resolveProjectFolder } from '../files/project-paths.js';
import { pathExists } from '../files/path-existence.js';
import { createProjectDataService } from '../project-data-service.js';
import { createCloudAuthorization } from './cloud-access-token.js';

/** The project-upload part of Renku Cloud's storage API, reached with the person's sign-in. */
const PROJECT_UPLOADS_PATH = '/cloud/project-uploads';

export interface CloudProjectUploadInput extends RenkuConfigPathOptions {
  projectName: string;
  fetcher?: typeof fetch;
  /** Called once the files are listed, with what storage may need. */
  onListed?: (listed: { fileCount: number; totalBytes: number }) => void;
  /** Called after each file storage did not have yet is sent. */
  onSent?: (sent: { files: number; bytes: number }) => void;
}

export interface CloudProjectUploadReport {
  projectName: string;
  projectId: string;
  saveId: string;
  /** The Renku Cloud address the project is in. */
  origin: string;
  fileCount: number;
  totalBytes: number;
  sentFiles: number;
  sentBytes: number;
}

/**
 * Sends a project on this computer to Renku Cloud as a new project, straight
 * to its storage: every project file storage does not have yet, then the
 * database and file list. The project exists in Renku Cloud only once the save
 * is recorded, so an interrupted upload leaves nothing half-made, and running
 * it again sends only what is still missing. Temporary files stay here.
 */
export async function uploadProjectToRenkuCloud(input: CloudProjectUploadInput): Promise<CloudProjectUploadReport> {
  const authorization = createCloudAuthorization(input);
  const session = await authorization.session();
  const storageRoot = await resolveRenkuStorageRoot(input);
  const projectFolder = resolveProjectFolder(storageRoot, input.projectName);
  if (!(await pathExists(resolveProjectDatabasePath(projectFolder)))) {
    throw new StructuredError({
      code: 'CORE_CLOUD_UPLOAD_PROJECT_MISSING',
      message: `There is no Renku project named ${input.projectName} in ${storageRoot}.`,
      suggestion: 'Pass the project name as the Project Library shows it.',
    });
  }
  const { id: projectId } = await createProjectDataService().resolveStudioProjectRef({ ...input, projectName: input.projectName });
  const client = new CloudStorageClient(`${session.origin}${PROJECT_UPLOADS_PATH}`, authorization.headers);
  await client.checkProjectUpload(projectId, input.projectName);
  const entries = await listProjectFileEntries(projectFolder, new FileHashCache());
  const totalBytes = entries.reduce((total, entry) => total + entry.size, 0);
  input.onListed?.({ fileCount: entries.length, totalBytes });
  const sent = { files: 0, bytes: 0 };
  const record = await writeProjectSave({
    client,
    projectFolder,
    filesFolder: projectFolder,
    folderName: input.projectName,
    entries,
    state: emptyProjectSaveState(projectId),
    onStoredFile: (progress) => {
      Object.assign(sent, progress);
      input.onSent?.(progress);
    },
  });
  if (!record) {
    throw new StructuredError({ code: 'CORE_CLOUD_UPLOAD_FAILED', message: `Renku Cloud did not record ${input.projectName}.`, suggestion: 'Run the upload again.' });
  }
  return { projectName: input.projectName, projectId, saveId: record.saveId, origin: session.origin, fileCount: entries.length, totalBytes, sentFiles: sent.files, sentBytes: sent.bytes };
}
