import type {
  DialoguePart,
  DialogueTurn,
  ScreenplayBlock,
  TextBlock,
  TextBlockType,
} from '../../../client/screenplay/blocks.js';
import type { Scene } from '../../../client/screenplay/model.js';
import { SCREENPLAY_LINE_WIDTHS, wrappedLineCount } from './screenplay-line-layout.js';

const SCENE_HEADING_LINES = 2;
const CUE_LINES = 1;
const BLANK_LINES = 1;

type BlockOfType<TType extends ScreenplayBlock['type']> = TType extends TextBlockType
  ? TextBlock
  : Extract<ScreenplayBlock, { type: TType }>;

type BlockLineCounters = {
  [TType in ScreenplayBlock['type']]: (block: BlockOfType<TType>) => number;
};

const wrappedText = (width: number) => (block: TextBlock): number => {
  const lines = wrappedLineCount(block.text, width);
  return lines === 0 ? 0 : lines + BLANK_LINES;
};

const BLOCK_LINE_COUNTERS: BlockLineCounters = {
  action: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  shot: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  specialHeading: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  titleCard: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  super: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  castList: wrappedText(SCREENPLAY_LINE_WIDTHS.action),
  transition: (block) => (block.text.trim().length === 0 ? 0 : 1 + BLANK_LINES),
  lyrics: wrappedText(SCREENPLAY_LINE_WIDTHS.lyrics),
  note: () => 0,
  dialogue: (block) =>
    CUE_LINES
    + partLines(block.parts, SCREENPLAY_LINE_WIDTHS.speech, SCREENPLAY_LINE_WIDTHS.parenthetical)
    + BLANK_LINES,
  dualDialogue: (block) =>
    CUE_LINES
    + Math.max(dualSideLines(block.left), dualSideLines(block.right))
    + BLANK_LINES,
};

function partLines(parts: DialoguePart[], speechWidth: number, parentheticalWidth: number): number {
  return parts.reduce(
    (lines, part) =>
      lines + wrappedLineCount(part.text, part.type === 'speech' ? speechWidth : parentheticalWidth),
    0,
  );
}

function dualSideLines(turn: DialogueTurn): number {
  return partLines(
    turn.parts,
    SCREENPLAY_LINE_WIDTHS.dualSpeech,
    SCREENPLAY_LINE_WIDTHS.dualParenthetical,
  );
}

function blockLines(block: ScreenplayBlock): number {
  const count = BLOCK_LINE_COUNTERS[block.type] as (block: ScreenplayBlock) => number;
  return count(block);
}

/** Printed lines one Scene takes in standard layout, heading included. */
export function sceneLines(scene: Scene): number {
  return scene.blocks.reduce((lines, block) => lines + blockLines(block), SCENE_HEADING_LINES);
}
