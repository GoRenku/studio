import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { AssetFileOwner, AssetFileSelectionTarget } from '../../client/asset-files.js';
import { ProjectDataError } from '../project-data-error.js';

/**
 * The text form commands and list documents use for Asset owners and
 * selection targets, such as `cast:<id>`, `look:<id>` or
 * `beat:<scene-id>:<beat-id>`.
 */

const SINGLE_ID_OWNER_PREFIXES = new Map<string, Exclude<AssetFileOwner['kind'], 'project' | 'sceneBeat'>>([
  ['inspirationFolder', 'inspirationFolder'],
  ['cast', 'castMember'],
  ['location', 'location'],
  ['prop', 'prop'],
  ['scene', 'scene'],
  ['lookbook', 'lookbook'],
  ['shot', 'shot'],
]);

const SCOPED_SELECTION_PREFIXES = {
  'location-world:': 'locationWorld',
  'look:': 'castLook',
  'costume:': 'castCostume',
} as const;

const SELECTABLE_OWNER_KINDS = new Set<AssetFileOwner['kind']>([
  'project', 'castMember', 'location', 'prop', 'lookbook', 'shot', 'sceneBeat',
]);

export function parseAssetFileOwnerText(value: string): AssetFileOwner {
  const owner = ownerFromText(value);
  if (!owner) {
    throw new ProjectDataError('CORE_ASSET_OWNER_TEXT_INVALID', `Invalid Asset owner: ${value}.`, {
      issues: [createDiagnosticError(
        'CORE_ASSET_OWNER_TEXT_INVALID',
        'Asset owner has an unsupported form.',
        { path: ['owner'] },
        'Use project, cast:<id>, location:<id>, prop:<id>, scene:<id>, lookbook:<id>, shot:<id>, inspirationFolder:<id>, or beat:<scene-id>:<beat-id>.'
      )],
    });
  }
  return owner;
}

export function parseAssetFileSelectionTargetText(value: string): AssetFileSelectionTarget {
  for (const [prefix, kind] of Object.entries(SCOPED_SELECTION_PREFIXES)) {
    const id = value.startsWith(prefix) ? value.slice(prefix.length) : '';
    if (id) {
      return { kind, id };
    }
  }
  const owner = ownerFromText(value);
  if (owner && SELECTABLE_OWNER_KINDS.has(owner.kind)) {
    return owner as AssetFileSelectionTarget;
  }
  throw new ProjectDataError('CORE_ASSET_SELECTION_TARGET_INVALID', `Invalid Asset selection target: ${value}.`, {
    issues: [createDiagnosticError(
      'CORE_ASSET_SELECTION_TARGET_INVALID',
      'Asset selection supports the Project, Cast Members, Cast Looks, Cast Costumes, Locations, Location Worlds, Props, Lookbooks, Shots, and Scene Beats.',
      { path: ['target'] },
      'Use project, cast:<id>, look:<id>, costume:<id>, location:<id>, location-world:<id>, prop:<id>, lookbook:<id>, shot:<id>, or beat:<scene-id>:<beat-id>.'
    )],
  });
}

function ownerFromText(value: string): AssetFileOwner | null {
  if (value === 'project') {
    return { kind: 'project' };
  }
  const parts = value.split(':');
  if (parts[0] === 'beat' && parts.length === 3 && parts[1] && parts[2]) {
    return { kind: 'sceneBeat', sceneId: parts[1], beatId: parts[2] };
  }
  const kind = parts.length === 2 && parts[1] ? SINGLE_ID_OWNER_PREFIXES.get(parts[0]!) : undefined;
  return kind ? { kind, id: parts[1]! } : null;
}
