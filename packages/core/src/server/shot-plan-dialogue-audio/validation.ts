import type { DialogueTurnRange } from '../../client/shot-plan-dialogue-audio.js';
import { ProjectDataError } from '../project-data-error.js';

export function validateDialogueTurnRange(range: DialogueTurnRange): DialogueTurnRange {
  if (
    !Number.isInteger(range.start)
    || !Number.isInteger(range.end)
    || range.start < 1
    || range.end < range.start
  ) {
    throw new ProjectDataError(
      'CORE_SHOT_PLAN_DIALOGUE_AUDIO_TURN_RANGE_INVALID',
      'Dialogue turn range must contain positive integers in ascending order.'
    );
  }
  return { start: range.start, end: range.end };
}

/** A turn range as commands and import lists write it: one turn number, `3`, or an ascending range, `2-4`. */
export function parseDialogueTurnRangeText(text: string | undefined): DialogueTurnRange {
  const match = text?.match(/^([1-9]\d*)(?:-([1-9]\d*))?$/);
  const start = Number(match?.[1]);
  const end = Number(match?.[2] ?? match?.[1]);
  if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    throw new ProjectDataError(
      'CORE_SHOT_PLAN_DIALOGUE_AUDIO_TURN_RANGE_INVALID',
      `Dialogue turn range must be one positive number or one ascending range. Received: ${text ?? '(missing)'}.`,
      { suggestion: 'Write the turns as <N> or <N-M>, such as 3 or 2-4.' },
    );
  }
  return { start, end };
}
