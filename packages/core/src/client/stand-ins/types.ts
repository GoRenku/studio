import type { SetBlock } from '../set-blocks/types.js';

export type CastStandInDetail = 'beard' | 'goatee' | 'crown' | 'apron' | 'longHair' | 'hat' | 'helmet';

/** The blocky figure that stands in for a Cast Member or an extra in staging. */
export interface CastStandIn {
  /** Standing height in metres. */
  height: number;
  color: string;
  details: CastStandInDetail[];
}

/** The rough block shape of a Prop; blocks are placed around the Prop's floor origin. */
export interface PropStandIn {
  blocks: SetBlock[];
}

export interface ReadCastStandInInput {
  projectName?: string;
  homeDir?: string;
  castMemberId: string;
}

export interface WriteCastStandInInput extends ReadCastStandInInput {
  /** The version the new stand-in was based on; `null` when the Cast Member has none yet. */
  expectedVersion: number | null;
  standIn: CastStandIn;
  filePath?: string;
}

export interface CastStandInReport {
  project: { id: string; projectName: string };
  castMemberId: string;
  name: string;
  version: number | null;
  standIn: CastStandIn | null;
  resourceKeys: string[];
}

export interface ReadPropStandInInput {
  projectName?: string;
  homeDir?: string;
  propId: string;
}

export interface WritePropStandInInput extends ReadPropStandInInput {
  expectedVersion: number | null;
  standIn: PropStandIn;
  filePath?: string;
}

export interface PropStandInReport {
  project: { id: string; projectName: string };
  propId: string;
  name: string;
  version: number | null;
  standIn: PropStandIn | null;
  resourceKeys: string[];
}
