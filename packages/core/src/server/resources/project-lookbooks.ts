import type {
  LookbookImage,
  LookbookKind,
  LookbookResource,
  LookbookSection,
  ProjectLookbooksResource,
  VisualLanguageProjectReport,
} from '../../client/index.js';
import type { ProjectRecord } from '../database/access/project.js';
import {
  readLookbookRecordByKind,
  requireLookbookRecordByKind,
  toLookbook,
  type LookbookRecord,
} from '../database/access/lookbook.js';
import { listLookbookSourceInspirationFolders } from '../database/access/lookbook-inspirations.js';
import { listLookbookImages } from '../database/access/lookbook-images.js';
import { listLookbookSheets } from '../database/access/lookbook-sheets.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type {
  ReadProjectLookbooksInput,
  ReadLookbookByKindInput,
} from '../project-data-service-contracts.js';
import { withProject } from '../project-operation.js';
import {
  studioVisualLanguageLookbookResourceKey,
  studioVisualLanguageLookbooksResourceKey,
} from '../studio-coordination/resource-keys.js';
import { lookbookSectionsForType } from '../visual-language-json/validator.js';
import { readSelectedAssetFileRecord } from '../database/access/selected-asset-files.js';
import { assetFileSelectionTargetKey } from '../asset-files/selection-targets.js';

export async function readProjectLookbooksResource(
  input: ReadProjectLookbooksInput
): Promise<ProjectLookbooksResource> {
  return withProject(input, ({ session, projectFolder, project }) => {
    const production = readLookbookRecordByKind(session, 'production');
    const storyboard = readLookbookRecordByKind(session, 'storyboard');
    return {
      valid: true,
      warnings: [],
      project: toProjectReport(project, projectFolder),
      production: production
        ? readLookbookResourceFromSession(session, projectFolder, project, production)
        : null,
      storyboard: storyboard
        ? readLookbookResourceFromSession(session, projectFolder, project, storyboard)
        : null,
      resourceKeys: [studioVisualLanguageLookbooksResourceKey()],
    };
  });
}

export async function readProductionLookbookResource(
  input: ReadLookbookByKindInput
): Promise<LookbookResource> {
  return readLookbookByKindResource(input, 'production');
}

export async function readStoryboardLookbookResource(
  input: ReadLookbookByKindInput
): Promise<LookbookResource> {
  return readLookbookByKindResource(input, 'storyboard');
}

async function readLookbookByKindResource(
  input: ReadLookbookByKindInput,
  kind: LookbookKind
): Promise<LookbookResource> {
  return withProject(input, ({ session, projectFolder, project }) =>
    readLookbookResourceFromSession(
      session,
      projectFolder,
      project,
      requireLookbookRecordByKind(session, kind)
    )
  );
}

export function readLookbookResourceFromSession(
  session: DatabaseSession,
  projectFolder: string,
  project: Pick<ProjectRecord, 'id' | 'projectName'>,
  row: LookbookRecord
): LookbookResource {
  const images = listLookbookImages(session, row.id);
  const selectedImageId = readSelectedAssetFileRecord(
    session,
    assetFileSelectionTargetKey({ kind: 'lookbook', id: row.id })
  )?.assetFileId ?? null;
  return {
    valid: true,
    warnings: [],
    project: toProjectReport(project, projectFolder),
    lookbook: toLookbook(row),
    sourceInspirationFolders: listLookbookSourceInspirationFolders(session, {
      projectFolder,
      lookbookId: row.id,
    }),
    selectedImageId,
    images,
    sheets: listLookbookSheets(session, row.id),
    imagesBySection: buildImagesBySection(row.kind, images),
    imagesByPoint: buildImagesByPoint(images),
    resourceKeys: [
      studioVisualLanguageLookbooksResourceKey(),
      studioVisualLanguageLookbookResourceKey(row.id),
    ],
  };
}

export function buildImagesBySection(
  kind: LookbookKind,
  images: LookbookImage[]
): Record<LookbookSection, LookbookImage[]> {
  const grouped = Object.fromEntries(
    lookbookSectionsForType(kind).map((section) => [section, []])
  ) as unknown as Record<LookbookSection, LookbookImage[]>;
  for (const image of images) {
    for (const section of image.sections) {
      grouped[section].push(image);
    }
  }
  return grouped;
}

export function buildImagesByPoint(
  images: LookbookImage[]
): Record<string, LookbookImage[]> {
  const grouped: Record<string, LookbookImage[]> = {};
  for (const image of images) {
    for (const pointId of image.points ?? []) {
      (grouped[pointId] ??= []).push(image);
    }
  }
  return grouped;
}

function toProjectReport(
  project: Pick<ProjectRecord, 'id' | 'projectName'>,
  projectFolder: string
): VisualLanguageProjectReport {
  return { id: project.id, projectName: project.projectName, projectFolder };
}
