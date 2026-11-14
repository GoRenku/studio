import type { AssetFileOwner } from '../../client/asset-files.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import type { ProjectRelativePath } from '../../client/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';

export type ProjectMediaKind = 'image' | 'audio' | 'video' | 'model' | 'text' | 'json' | 'document' | 'file';

export type ProjectAssetFileNamingMode =
  | { kind: 'generated' }
  | { kind: 'external' };

export type ProjectAssetFileDestination =
  | { kind: 'inspiration'; folderId: string }
  | { kind: 'research' }
  | { kind: 'project.cover' }
  | { kind: 'screenplay.source' }
  | { kind: 'screenplay.supportingMaterial' }
  | {
      kind: 'assetFile.imageEdit';
      sourceAssetFileId: string;
    }
  | {
      kind: 'assetFile.videoEdit';
      sourceAssetFileId: string;
    }
  | { kind: 'shotPlan.previs'; shotPlanId: string }
  | { kind: 'shotPlan.video'; shotPlanId: string }
  | {
      kind: 'shotPlan.videoReference';
      shotPlanId: string;
      role: 'first-frame' | 'last-frame' | 'storyboard' | 'reference';
    }
  | { kind: 'cast.characterSheet'; castMemberId: string; semanticName?: string }
  | { kind: 'cast.profile'; castMemberId: string }
  | { kind: 'cast.castingCandidate'; castMemberId: string }
  | {
      kind: 'cast.voiceSample';
      castMemberId: string;
      castVoiceId: string;
      referenceName: string;
    }
  | { kind: 'location.sheet'; locationId: string; semanticName?: string }
  | { kind: 'location.hero'; locationId: string }
  | { kind: 'location.world'; locationId: string }
  | { kind: 'prop.sheet'; propId: string; semanticName?: string }
  | { kind: 'prop.hero'; propId: string }
  | { kind: 'visualLanguage.lookbookImage'; lookbookId: string; semanticName?: string }
  | { kind: 'visualLanguage.lookbookSheet'; lookbookId: string; semanticName?: string }
  | {
      kind: 'shot.image';
      shotPlanId: string;
      shotId: string;
    }
  | {
      kind: 'shotPlan.dialogueAudio';
      shotPlanId: string;
      turnStartNumber: number;
      turnEndNumber: number;
    }
  | {
      kind: 'scene.storyboardImage';
      sceneId: string;
      iterationFolder: ProjectRelativePath;
      beatNumber: string;
    };

export type ProjectTemporaryFileDestination =
  | { kind: 'location.world' }
  | { kind: 'operation' }
  | { kind: 'import' }
  | { kind: 'qa' }
  | { kind: 'scratch' }
  | { kind: 'scene.storyboardSourceSheet'; sceneId: string };

export interface ProjectReferenceFileValidation {
  projectRelativePath: ProjectRelativePath;
  sizeBytes: number;
}

export interface PersistProjectAssetFileInput {
  session: DatabaseSession;
  files: ProjectFileStore;
  assetFileId: string;
  sourceProjectRelativePath: string;
  destination: ProjectAssetFileDestination;
  namingMode: ProjectAssetFileNamingMode;
  owner: AssetFileOwner;
  assetFileMetadata: RetainedAssetFileMetadata;
  mediaKind: ProjectMediaKind;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  now: string;
}

export interface ProjectAssetFileWriteSet {
  readonly files: ProjectFileStore;
  readonly createdProjectRelativePaths: readonly ProjectRelativePath[];
  readonly committed: boolean;
  recordCreatedFile(projectRelativePath: ProjectRelativePath): void;
  markCommitted(): void;
}

export interface RetainedAssetFileMetadata {
  type: string;
  title: string | null;
  origin: string;
  localeId?: string | null;
  oneLineSummary?: string | null;
  referenceName?: string | null;
  tags?: string[];
  generationProvenance?: MediaGenerationProvenance | null;
  imageEditSourceAssetFileId?: string;
  authoredFromShotPlanId?: string | null;
  previsRevisionId?: string | null;
}
