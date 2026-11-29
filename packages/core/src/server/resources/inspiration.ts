import type {
  InspirationFolder,
  InspirationFolderListItem,
  InspirationResource,
} from '../../client/index.js';
import type { InspirationFolderRecord } from '../database/access/inspiration-folders.js';
import { listInspirationFolderRecords } from '../database/access/inspiration-folders.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import { listAssetFilesInSession } from '../asset-files/projection.js';
import type { ListInspirationFoldersInput } from '../project-data-service-contracts.js';
import { withProject } from '../project-operation.js';

export async function readInspirationResource(
  input: ListInspirationFoldersInput
): Promise<InspirationResource> {
  return withProject(input, ({ session }) => {
    const folders = listInspirationFolderRecords(session, input);
    return {
      folders: {
        items: folders.items.map((folder) => toInspirationFolderListItem(session, folder)),
        nextCursor: folders.nextCursor,
      },
    };
  });
}

function toInspirationFolderListItem(
  session: DatabaseSession,
  folder: InspirationFolderRecord
): InspirationFolderListItem {
  const images = listAssetFilesInSession(session, { owner: { kind: 'inspirationFolder', id: folder.id },
    type: 'inspiration_image', mediaKind: 'image' });
  return {
    folder: toInspirationFolder(folder),
    cardImage: images[0] ?? null,
    imageCount: images.length,
  };
}

export function toInspirationFolder(
  row: Pick<InspirationFolderRecord, 'id' | 'name' | 'projectRelativePath'>
): InspirationFolder {
  return {
    id: row.id,
    name: row.name,
    projectRelativePath: normalizeProjectRelativePath(row.projectRelativePath),
  };
}
