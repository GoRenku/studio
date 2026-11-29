import type { AssetFile } from './asset-files.js';

export interface ImportShotPlanReferenceInput extends ReadShotPlanAssetFilesInput {
  previsRevisionId?: string;
  sourceProjectRelativePath: string;
  mediaKind: 'image' | 'video' | 'audio';
  title: string;
  summary?: string;
}

export interface ShotPlanReferenceImportReport {
  valid: true;
  assetFile: AssetFile;
  resourceKeys: string[];
  project: { projectName: string; id: string; projectFolder: string };
}

/** Several references for one Shot Plan, registered together: all of them or none. */
export interface ShotPlanReferenceImportList {
  references: Array<{
    /** Project-relative path of the file to register. */
    source: string;
    mediaKind: 'image' | 'video' | 'audio';
    title: string;
    summary?: string;
    /** The exact Previs revision the reference was made from; a Previs plan needs it. */
    previsRevision?: string;
  }>;
}

export interface ImportShotPlanReferencesInput extends ReadShotPlanAssetFilesInput {
  /** A `ShotPlanReferenceImportList`, checked by the import. */
  document: unknown;
}

export interface ShotPlanReferenceListImportReport {
  valid: true;
  /** The registered references, in list order. */
  assetFiles: AssetFile[];
  resourceKeys: string[];
  project: { projectName: string; id: string; projectFolder: string };
}

export interface ReadShotPlanAssetFilesInput {
  projectName?: string;
  homeDir?: string;
  shotPlanId: string;
}

export interface DiscardShotPlanAssetFileInput extends ReadShotPlanAssetFilesInput {
  assetFileId: string;
}

export interface ShotPlanAssetFileGroup {
  role: 'first-frame' | 'last-frame' | 'storyboard' | 'reference';
  assetFiles: AssetFile[];
}

export interface ShotPlanAssetFiles {
  shotPlan: { id: string; sceneId: string; title: string };
  groups: ShotPlanAssetFileGroup[];
  resourceKeys: string[];
}
