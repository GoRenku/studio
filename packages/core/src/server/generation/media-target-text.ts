import {
  MEDIA_PURPOSE_TARGET_KINDS,
  type MediaPurpose,
  type MediaTarget,
} from '../../client/media-attachments.js';
import { ProjectDataError } from '../project-data-error.js';

/** How each kind of media target is written: `<prefix>:<id>`, or `project` for the Project. */
const TARGET_PREFIXES: Record<MediaTarget['kind'], string> = {
  project: 'project',
  assetFile: 'assetFile',
  lookbook: 'lookbook',
  castMember: 'cast',
  castingRound: 'casting-round',
  location: 'location',
  prop: 'prop',
  scene: 'scene',
  shot: 'shot',
  shotPlan: 'shot-plan',
};

export type MediaPurposeTarget<TPurpose extends MediaPurpose> = Extract<MediaTarget, {
  kind: (typeof MEDIA_PURPOSE_TARGET_KINDS)[TPurpose];
}>;

/**
 * Reads a purpose's target as commands and import lists write it, such as
 * `cast:<id>` for `cast.profile` or `shot-plan:<id>` for a Shot Plan video.
 */
export function parseMediaTargetText<TPurpose extends MediaPurpose>(
  purpose: TPurpose,
  text: string,
): MediaPurposeTarget<TPurpose> {
  const kind = MEDIA_PURPOSE_TARGET_KINDS[purpose];
  const prefix = TARGET_PREFIXES[kind];
  if (kind === 'project') {
    if (text !== 'project') {
      throw invalidTarget(purpose, text, 'project');
    }
    return { kind, id: 'project' } as MediaPurposeTarget<TPurpose>;
  }
  const [textKind, id, extra] = text.split(':');
  if (textKind !== prefix || !id || extra !== undefined) {
    throw invalidTarget(purpose, text, `${prefix}:<id>`);
  }
  return (kind === 'assetFile' ? { kind, assetFileId: id } : { kind, id }) as MediaPurposeTarget<TPurpose>;
}

function invalidTarget(purpose: MediaPurpose, text: string, expected: string): ProjectDataError {
  return new ProjectDataError(
    'CORE_GENERATION_TARGET_INVALID',
    `${purpose} target must use ${expected}. Received: ${text}.`,
    { suggestion: `Write the target as ${expected}.` },
  );
}
