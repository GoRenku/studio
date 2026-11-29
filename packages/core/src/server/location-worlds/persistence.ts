import type {
  LocationWorldGenerationDocument,
  LocationWorldGenerationReport,
} from '../../client/index.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { selectAssetFileInSession } from '../asset-files/selection.js';
import { assetFileOwnerResourceKeys } from '../asset-files/resource-keys.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { readProjectRecord } from '../database/access/project.js';
import { createRandomIdGenerator, type ProjectIdGenerator } from '../entity-ids.js';
import { withProject } from '../project-operation.js';
import {
  commitProjectAssetFileWriteSet,
  createProjectAssetFileWriteSet,
  persistProjectAssetFile,
  rollbackProjectAssetFileWriteSet,
  writeProjectTemporaryFile,
} from '../project-asset-files/index.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { locationWorldTitle } from './asset-files.js';
import {
  validateLocationWorldInput,
  type LocationWorldSourceImage,
  type PreparedLocationWorldGeneration,
} from './input.js';

type ProjectInput = RenkuConfigPathOptions & { projectName?: string };

/** Checks a generation document and reads its source images for the World provider. */
export async function prepareLocationWorldGeneration(
  input: ProjectInput & { document: LocationWorldGenerationDocument }
): Promise<PreparedLocationWorldGeneration> {
  return withProject(input, async ({ session, files }) => {
    const validated = validateLocationWorldInput({ document: input.document, session, files });
    return {
      document: validated.document,
      location: validated.location,
      source: validated.source.kind === 'panorama'
        ? { kind: 'panorama', image: await readSourceImage(files, validated.source.image) }
        : { kind: 'multiImage', images: await Promise.all(validated.source.images.map((image) => readSourceImage(files, image))) },
    };
  });
}

/** Saves the SPZ file the World provider generated as the Location's selected World. */
export async function persistLocationWorldGeneration(
  input: ProjectInput & {
    document: LocationWorldGenerationDocument;
    world: Uint8Array;
    provider: LocationWorldGenerationReport['provider'];
  },
  dependencies: { idGenerator?: ProjectIdGenerator; now?: () => string } = {},
): Promise<LocationWorldGenerationReport> {
  return withProject(input, async ({ session, projectFolder, files }) => {
    const validated = validateLocationWorldInput({
      document: input.document,
      session,
      files,
    });
    if (input.world.byteLength === 0) {
      throw new ProjectDataError('LOCATION_WORLD_OUTPUT_MISSING', 'The Location World provider returned an empty SPZ file.');
    }
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', `Project database has no project row: ${session.databasePath}.`);
    }
    const idGenerator = dependencies.idGenerator ?? createRandomIdGenerator();
    const assetFileId = idGenerator.next('asset_file');
    const now = dependencies.now?.() ?? new Date().toISOString();
    const owner = { kind: 'location' as const, id: validated.location.id };
    const { projectRelativePath: sourceProjectRelativePath } = await writeProjectTemporaryFile({
      files,
      destination: { kind: 'location.world' },
      fileNameHint: 'location-world.spz',
      contents: input.world,
    });
    const writeSet = createProjectAssetFileWriteSet({ files });
    try {
      session.db.transaction((tx) => {
        const txSession = { ...session, db: tx };
        persistProjectAssetFile({
          owner: owner,
          assetFileMetadata: {
            type: 'location_world',
            title: locationWorldTitle(validated.location),
            origin: input.provider.name
          },
          session: txSession,
          files,
          writeSet,
          assetFileId,
          sourceProjectRelativePath,
          destination: { kind: 'location.world', locationId: validated.location.id },
          namingMode: { kind: 'generated' },
          mediaKind: 'model',
          mimeType: 'application/octet-stream',
          now,
        });
        selectAssetFileInSession(txSession, {
          target: { kind: 'locationWorld', id: validated.location.id },
          assetFileId,
          now,
        });
      });
      commitProjectAssetFileWriteSet(writeSet);
    } catch {
      rollbackProjectAssetFileWriteSet(writeSet);
      throw new ProjectDataError(
        'LOCATION_WORLD_PERSISTENCE_FAILED',
        'The generated World could not be saved to the Project.',
      );
    } finally {
      files.remove(sourceProjectRelativePath, { recursive: false });
    }
    const assetFile = readOwnedAssetFile(session, { owner, assetFileId });
    if (!assetFile) {
      throw new ProjectDataError('LOCATION_WORLD_PERSISTENCE_FAILED', 'The saved Location World could not be read back.');
    }
    return {
      valid: true,
      warnings: [],
      project: { projectName: project.projectName, id: project.id, projectFolder },
      location: validated.location,
      assetFile,
      selectedAssetFileId: assetFile.id,
      provider: input.provider,
      resourceKeys: assetFileOwnerResourceKeys(session, owner),
    };
  });
}

async function readSourceImage(
  files: ProjectFileStore,
  image: Omit<LocationWorldSourceImage, 'bytes'>,
): Promise<LocationWorldSourceImage> {
  return { ...image, bytes: await files.readBytes(image.projectRelativePath) };
}
