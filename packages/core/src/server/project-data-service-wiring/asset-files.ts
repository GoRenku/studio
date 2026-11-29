import { importReferenceFiles } from '../reference-files/index.js';
import { importFaceMaskedReference, showFaceMaskedReference } from '../face-masked-references/index.js';
import { discardAssetFile } from '../commands/discard-asset-file.js';
import { restoreAssetFile } from '../commands/restore-asset-file.js';
import {
  clearAssetFileSelection,
  listAssetFilePage,
  listAssetFiles,
  resolveProjectAssetFile,
  resolveProjectAssetFileById,
  selectAssetFile,
  selectAssetFiles,
  updateAssetFile,
} from '../asset-files/index.js';
import type { ProjectDataService } from '../project-data-service-contracts.js';

export function createAssetFileServiceWiring(): Pick<
  ProjectDataService,
  | 'importReferenceFiles'
  | 'importFaceMaskedReference'
  | 'showFaceMaskedReference'
  | 'listAssetFilePage'
  | 'resolveProjectAssetFile'
  | 'resolveProjectAssetFileById'
  | 'updateAssetFile'
  | 'listAssetFiles'
  | 'selectAssetFile'
  | 'selectAssetFiles'
  | 'clearAssetFileSelection'
  | 'discardAssetFile'
  | 'restoreAssetFile'
> {
  return {
    importReferenceFiles,
    importFaceMaskedReference,
    showFaceMaskedReference,
    listAssetFilePage,
    resolveProjectAssetFile,
    resolveProjectAssetFileById,
    updateAssetFile,
    listAssetFiles,
    selectAssetFile,
    selectAssetFiles,
    clearAssetFileSelection,
    discardAssetFile,
    restoreAssetFile,
  };
}
