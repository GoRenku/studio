import crypto from 'node:crypto';
import path from 'node:path';
import type { ProjectRelativePath } from '../../client/index.js';
import { PROJECT_TMP_ROOT, STORYBOARDS_ROOT, kebabCasePathSegment } from '../files/asset-paths.js';
import { joinProjectRelativePath } from '../files/project-relative-paths.js';
import { copyProjectFileSource, projectFileSourceName, type ProjectFileSource } from '../project-files/project-file-source.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { requireSceneStorageContext } from './owner-lookups.js';
import { allocateProjectRelativeFilePath } from './path-allocation.js';
import type { ProjectTemporaryFileDestination } from './types.js';

export async function writeProjectTemporaryFile(input: {
  files: ProjectFileStore;
  destination: ProjectTemporaryFileDestination;
  fileNameHint: string;
  contents: Uint8Array;
}): Promise<{
  projectRelativePath: ProjectRelativePath;
}> {
  const projectRelativePath = await allocateProjectTemporaryFilePath(input);
  await input.files.writeBytes(projectRelativePath, input.contents);
  return { projectRelativePath };
}

/** Copies a file a command brings in, from outside the Project or from a Project file, to a fresh temporary Project path. */
export async function importProjectTemporaryFile(input: {
  files: ProjectFileStore;
  destination: ProjectTemporaryFileDestination;
  source: ProjectFileSource;
}): Promise<{
  projectRelativePath: ProjectRelativePath;
}> {
  const projectRelativePath = await allocateProjectTemporaryFilePath({
    ...input,
    fileNameHint: path.basename(projectFileSourceName(input.source)),
  });
  await copyProjectFileSource(input.files, input.source, projectRelativePath);
  return { projectRelativePath };
}

/**
 * A temporary path no other operation can be given: concurrent operations
 * that bring in files with the same name must not share one.
 */
async function allocateProjectTemporaryFilePath(input: {
  files: ProjectFileStore;
  destination: ProjectTemporaryFileDestination;
  fileNameHint: string;
}): Promise<ProjectRelativePath> {
  const root = await resolveTemporaryFileRoot({
    destination: input.destination,
  });
  const fileName = kebabCasePathSegment(
    path.parse(input.fileNameHint).name,
    'temporary-file'
  );
  const extension = path.extname(input.fileNameHint) || '.bin';
  return allocateProjectRelativeFilePath({
    files: input.files,
    parent: root,
    baseName: `${fileName}-${crypto.randomUUID().slice(0, 13).replace('-', '')}`,
    extension,
  });
}

export async function resolveTemporaryFileRoot(input: {
  session?: Parameters<typeof requireSceneStorageContext>[0];
  destination: ProjectTemporaryFileDestination;
}): Promise<ProjectRelativePath> {
  if (input.destination.kind === 'location.world') {
    return joinProjectRelativePath(PROJECT_TMP_ROOT, 'media', 'location-world');
  }
  if (input.destination.kind === 'operation') {
    return joinProjectRelativePath(PROJECT_TMP_ROOT, 'operations');
  }
  if (input.destination.kind === 'import') {
    return joinProjectRelativePath(PROJECT_TMP_ROOT, 'imports');
  }
  if (input.destination.kind === 'qa') {
    return joinProjectRelativePath(PROJECT_TMP_ROOT, 'qa');
  }
  if (input.destination.kind === 'scratch') {
    return joinProjectRelativePath(PROJECT_TMP_ROOT, 'scratch');
  }
  const scene = requireSceneStorageContext(input.session, input.destination.sceneId);
  return joinProjectRelativePath(
    STORYBOARDS_ROOT,
    scene.pathSegment,
    'tmp'
  );
}
