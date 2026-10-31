import type { ProjectRelativePath } from './project/index.js';

export interface ImportFaceMaskedReferenceInput {
  projectName: string;
  homeDir?: string;
  assetFileId: string;
  sourceProjectRelativePath: string;
  replace?: boolean;
}

export interface ShowFaceMaskedReferenceInput {
  projectName: string;
  homeDir?: string;
  assetFileId: string;
}

export interface FaceMaskedReference {
  sourceAssetFileId: string;
  sourceProjectRelativePath: ProjectRelativePath;
  faceMaskedProjectRelativePath: ProjectRelativePath;
  exists: boolean;
}

export interface FaceMaskedReferenceImportReport {
  valid: true;
  project: { projectName: string; id: string; projectFolder: string };
  sourceAssetFileId: string;
  sourceProjectRelativePath: ProjectRelativePath;
  faceMaskedProjectRelativePath: ProjectRelativePath;
  replaced: boolean;
}
