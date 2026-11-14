import { readProjectRecord } from '../../database/access/project.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import { createRandomIdGenerator, type ProjectIdGenerator } from '../../entity-ids.js';
import { ProjectDataError } from '../../project-data-error.js';
import { studioProjectAssetFilesResourceKey } from '../../studio-coordination/resource-keys.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import {
  commitProjectAssetFileWriteSet,
  createProjectAssetFileWriteSet,
  rollbackProjectAssetFileWriteSet,
} from '../../project-asset-files/index.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import type {
  ImportScreenplaySupportingMaterialInput,
  ImportScreenplaySupportingMaterialReport,
} from './contracts.js';
import {
  destinationConflict,
  destinationWriteFailure,
  findExistingScreenplaySupportingMaterial,
  isProjectAssetFileDestinationConflict,
  isProjectAssetFileDestinationWriteFailure,
  isProjectAssetFileSourceReadFailure,
  persistScreenplaySupportingMaterial,
} from './persistence.js';
import {
  importScreenplaySupportingMaterialSource,
  supportingMaterialInvalidSource,
  type ScreenplaySupportingMaterialSource,
} from './source.js';

interface ScreenplaySupportingMaterialDependencies {
  idGenerator?: ProjectIdGenerator;
  now?: () => string;
}

export async function importScreenplaySupportingMaterial(
  input: ImportScreenplaySupportingMaterialInput,
  dependencies: ScreenplaySupportingMaterialDependencies = {},
): Promise<ImportScreenplaySupportingMaterialReport> {
  const { projectFolder, session, files } = await openProjectSession(input);
  try {
    const source = await importScreenplaySupportingMaterialSource(files, input.sourcePath);
    try {
      return retainScreenplaySupportingMaterial({ session, projectFolder, files, source }, dependencies);
    } finally {
      files.remove(source.stagedSourcePath, { recursive: false });
    }
  } finally {
    session.close();
  }
}

/** Retains staged material as a Project Asset, or returns the Asset that already holds the same bytes. */
export function retainScreenplaySupportingMaterial(
  input: {
    session: DatabaseSession;
    projectFolder: string;
    files: ProjectFileStore;
    source: ScreenplaySupportingMaterialSource;
  },
  dependencies: ScreenplaySupportingMaterialDependencies = {},
): ImportScreenplaySupportingMaterialReport {
  const { projectFolder, session, files, source } = input;
  const writeSet = createProjectAssetFileWriteSet({ files });
  try {
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError(
        'PROJECT_DATA021',
        `Project database has no project row: ${session.databasePath}.`,
      );
    }
    const existing = findExistingScreenplaySupportingMaterial({
      session,
      files,
      sha256: source.sha256,
    });
    if (existing) {
      return report({
        status: 'unchanged',
        project,
        projectFolder,
        material: existing,
      });
    }

    const ids = dependencies.idGenerator ?? createRandomIdGenerator();
    const now = (dependencies.now ?? (() => new Date().toISOString()))();
    let material: ImportScreenplaySupportingMaterialReport['material'] | undefined;
    session.db.transaction((tx) => {
      material = persistScreenplaySupportingMaterial({
        session: { ...session, db: tx },
        files,
        source,
        assetFileId: ids.next('asset_file'),
        now,
        writeSet,
      });
    });
    if (!material) {
      throw destinationConflict('Imported supporting material was not returned after persistence.');
    }
    commitProjectAssetFileWriteSet(writeSet);
    return report({
      status: 'imported',
      project,
      projectFolder,
      material,
    });
  } catch (error) {
    rollbackProjectAssetFileWriteSet(writeSet);
    if (isProjectAssetFileDestinationConflict(error)) {
      throw destinationConflict('Could not allocate a supporting-material destination under screenplay/.');
    }
    if (isProjectAssetFileSourceReadFailure(error)) {
      throw supportingMaterialInvalidSource(
        `Supporting material became unreadable during import: ${source.filename}.`,
      );
    }
    if (isProjectAssetFileDestinationWriteFailure(error)) {
      throw destinationWriteFailure();
    }
    throw error;
  }
}

function report(input: {
  status: ImportScreenplaySupportingMaterialReport['status'];
  project: { id: string; projectName: string };
  projectFolder: string;
  material: ImportScreenplaySupportingMaterialReport['material'];
}): ImportScreenplaySupportingMaterialReport {
  return {
    valid: true,
    warnings: [],
    status: input.status,
    project: {
      id: input.project.id,
      projectName: input.project.projectName,
      projectFolder: input.projectFolder,
    },
    material: input.material,
    resourceKeys: input.status === 'imported' ? [studioProjectAssetFilesResourceKey()] : [],
  };
}
