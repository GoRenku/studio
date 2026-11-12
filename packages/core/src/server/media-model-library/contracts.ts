import type { RenkuConfigPathOptions } from '../config/index.js';

export interface MediaModelRoute {
  provider: string;
  apiId: string;
  name: string;
}

export interface PersonalMediaModelLibrary {
  formatVersion: 1;
  entries: MediaModelRoute[];
}

export interface MediaModelDiscoveryRoute extends MediaModelRoute {
  source: 'bundled' | 'personal';
  hasBundledEntry: boolean;
}

export interface MediaModelLibraryQuery extends RenkuConfigPathOptions {
  /** Each a path, or a `skill:<skill>/<path>` reference to a bundled skill's route index. */
  bundledRouteIndexPaths?: readonly string[];
  provider?: string;
  query?: string;
}

export interface MediaModelIdentity {
  provider: string;
  apiId: string;
}

export interface PersonalMediaModelMutation extends RenkuConfigPathOptions {
  expectedRevision: string | null;
}

export interface PersonalModelGuide extends MediaModelIdentity {
  guidePath: string;
  /** The guide's Markdown exactly as written, or null before one is written. */
  markdown: string | null;
}

export interface PersonalModelGuideWriteReport extends MediaModelIdentity {
  guidePath: string;
  bytes: number;
}
