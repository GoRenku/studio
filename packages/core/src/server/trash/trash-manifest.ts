import type {
  GarbageCollectionReport,
  ProjectRelativePath,
  TrashItem,
  TrashProjectReport,
} from '../../client/index.js';
import {
  joinProjectRelativePath,
} from '../files/project-relative-paths.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';

export interface EmptyTrashManifestInput {
  files: ProjectFileStore;
  project: TrashProjectReport;
  operationId: string;
  items: TrashItem[];
  trashFiles: GarbageCollectionReport['files'];
  createdAt: string;
  dryRun: boolean;
}

export async function writeTrashManifest(
  input: EmptyTrashManifestInput
): Promise<string> {
  const manifestProjectRelativePath = trashManifestProjectRelativePath(input.operationId);
  await input.files.writeText(
    manifestProjectRelativePath,
    `${JSON.stringify(
      {
        version: 1,
        operationId: input.operationId,
        project: input.project,
        createdAt: input.createdAt,
        dryRun: input.dryRun,
        items: input.items,
        files: input.trashFiles,
      },
      null,
      2
    )}\n`
  );
  return manifestProjectRelativePath;
}
export function trashManifestProjectRelativePath(operationId: string): ProjectRelativePath {
  return joinProjectRelativePath(
    '.renku',
    'trash',
    'emptied',
    operationId,
    'manifest.json'
  );
}
