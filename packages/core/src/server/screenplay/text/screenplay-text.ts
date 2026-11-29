import type { Scene, Screenplay, ScreenplayBlock } from '../../../client/screenplay/index.js';
import { ProjectDataError } from '../../project-data-error.js';
import { renderScreenplaySceneContextText } from '../context/scene-text.js';
import { projectCanonicalScreenplayStructure } from '../projections/structure.js';
import { selectScenesInProductionNumberRange } from '../scene-selection.js';

/** Which part of the screenplay to print, and how much of each Scene. */
export interface ScreenplayTextSelection {
  /** A production-number range, `<first>-<last>` or one number. */
  scenes?: string;
  /** A character name, matched exactly as the screenplay writes it. */
  character?: string;
  /** Scene numbers and headings only. */
  outline?: boolean;
}

/**
 * The screenplay as plain text, Scene by Scene in screenplay order, each
 * heading led by its production number. The whole screenplay also prints its
 * opening. A character keeps the Scenes where the character speaks or is named
 * in a heading or action line.
 */
export function renderScreenplayText(input: { screenplay: Screenplay } & ScreenplayTextSelection): string {
  const ordered = projectCanonicalScreenplayStructure(input.screenplay).scenes;
  const inRange = input.scenes === undefined
    ? ordered
    : selectScenesInProductionNumberRange(input.screenplay, input.scenes);
  const scenes = input.character === undefined
    ? inRange
    : inRange.filter(characterFilter(ordered, input.character));
  const sceneTexts = scenes.map((scene) => input.outline
    ? numberedHeading(scene)
    : renderScreenplaySceneContextText({ scene: { ...scene, heading: numberedHeading(scene) }, screenplay: input.screenplay }));
  const wholeScreenplay = input.scenes === undefined && input.character === undefined && !input.outline;
  const opening = wholeScreenplay ? input.screenplay.opening.map((element) => element.text) : [];
  return [...opening, ...sceneTexts].filter((part) => part.length > 0).join(input.outline ? '\n' : '\n\n');
}

function numberedHeading(scene: Scene): string {
  return scene.productionNumber === undefined ? scene.heading : `${scene.productionNumber}. ${scene.heading}`;
}

/** Keeps the Scenes that feature the character; fails when no Scene of the screenplay does. */
function characterFilter(ordered: Scene[], character: string): (scene: Scene) => boolean {
  const name = character.trim();
  if (name.length === 0) {
    throw new ProjectDataError('SCREENPLAY_TEXT_CHARACTER_INVALID', 'The character name is empty.', {
      suggestion: 'Pass the name as the screenplay writes it above a line of dialogue, such as MARA.',
    });
  }
  const named = wholeWord(name);
  const features = (scene: Scene) => named.test(scene.heading)
    || scene.blocks.some((block) => blockFeaturesCharacter(block, name, named));
  if (!ordered.some(features)) {
    throw new ProjectDataError('SCREENPLAY_CHARACTER_NOT_FOUND', `No Scene features the character ${name}.`, {
      suggestion: 'Character names match exactly as the screenplay writes them, including capitals, such as the name above a line of dialogue.',
    });
  }
  return features;
}

function blockFeaturesCharacter(block: ScreenplayBlock, name: string, named: RegExp): boolean {
  switch (block.type) {
    case 'dialogue':
      return block.characterName === name;
    case 'dualDialogue':
      return block.left.characterName === name || block.right.characterName === name;
    case 'action':
      return named.test(block.text);
    default:
      return false;
  }
}

/** The exact name, not as part of a longer word. */
function wholeWord(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
}
