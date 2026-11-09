import type { StagePick } from './scene/stage-world';

/**
 * What the director has selected: something on the stage, or the edit (the
 * cameras the recording films, cut by cut). The camera window shows and plays
 * the selected camera, and the edit for anything else.
 */
export type StagingSelection = StagePick | { kind: 'edit'; key: 'edit' };

export const EDIT_SELECTION: StagingSelection = { kind: 'edit', key: 'edit' };

/** The part of a selection the set view can highlight. */
export function stagePickOf(selection: StagingSelection | null): StagePick | null {
  return selection && selection.kind !== 'edit' ? selection : null;
}
