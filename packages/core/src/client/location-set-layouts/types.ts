import type { SetBlock } from '../set-blocks/types.js';

/** One named, selectable part of a Location set, such as the council table. */
export interface LocationSetObject {
  key: string;
  label: string;
  blocks: SetBlock[];
}

/** The rough block set of a Location, shared by every staging at that Location. */
export interface LocationSetLayout {
  objects: LocationSetObject[];
}

export interface ReadLocationSetLayoutInput {
  projectName?: string;
  homeDir?: string;
  locationId: string;
}

export interface WriteLocationSetLayoutInput extends ReadLocationSetLayoutInput {
  /** The version the new layout was based on; `null` when the Location has no layout yet. */
  expectedVersion: number | null;
  layout: LocationSetLayout;
  filePath?: string;
}

export interface LocationSetLayoutReport {
  project: { id: string; projectName: string };
  locationId: string;
  locationName: string;
  /** `null` until a layout is written. */
  version: number | null;
  layout: LocationSetLayout | null;
  resourceKeys: string[];
}
