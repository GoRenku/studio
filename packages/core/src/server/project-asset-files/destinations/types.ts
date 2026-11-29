import type { ProjectRelativePath } from '../../../client/index.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import type {
  ProjectAssetFileDestination,
  ProjectAssetFileNamingMode,
  ProjectMediaKind,
} from '../types.js';

export type DestinationKind = ProjectAssetFileDestination['kind'];

export type DestinationForKind<K extends DestinationKind> = Extract<
  ProjectAssetFileDestination,
  { kind: K }
>;

export interface DestinationFileInput<K extends DestinationKind> {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: DestinationForKind<K>;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath: ProjectRelativePath;
  mediaKind: ProjectMediaKind;
  now: string;
  outputFormatHint?: string;
  reservedProjectRelativePaths: ReadonlySet<ProjectRelativePath>;
}

export interface DestinationRootInput<K extends DestinationKind> {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: DestinationForKind<K>;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath?: ProjectRelativePath;
  now: string;
}

export interface DestinationOutputNamesInput<K extends DestinationKind> {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: DestinationForKind<K>;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath: ProjectRelativePath;
  mediaKind: ProjectMediaKind;
  outputCount: number;
  now: string;
  outputFormatHint?: string;
  reservedProjectRelativePaths: ReadonlySet<ProjectRelativePath>;
}

export interface DestinationResolver<K extends DestinationKind> {
  resolveFile(input: DestinationFileInput<K>): ProjectRelativePath;
  resolveRoot(input: DestinationRootInput<K>): ProjectRelativePath;
  resolveOutputNames(input: DestinationOutputNamesInput<K>): string[];
}

export type DestinationResolverRegistry = {
  [K in DestinationKind]: DestinationResolver<K>;
};
