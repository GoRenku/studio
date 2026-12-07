import { describe, expect, it } from 'vitest';
import type { ScreenplayBlock } from '../../../client/screenplay/blocks.js';
import type { Scene } from '../../../client/screenplay/model.js';
import { wrappedLineCount } from './screenplay-line-layout.js';
import { measureScreenplayLength } from './screenplay-length.js';

function scene(id: string, blocks: ScreenplayBlock[]): Scene {
  return { id, heading: `INT. ROOM ${id} - DAY`, blocks };
}

const words = (count: number, word = 'abcd') => Array.from({ length: count }, () => word).join(' ');

describe('wrappedLineCount', () => {
  it('wraps greedily on whitespace at the given width', () => {
    expect(wrappedLineCount('', 10)).toBe(0);
    expect(wrappedLineCount('abcd abcd', 9)).toBe(1);
    expect(wrappedLineCount('abcd abcd', 8)).toBe(2);
    expect(wrappedLineCount('  abcd   \n\n abcd ', 61)).toBe(2);
  });

  it('splits a word longer than the width at the width', () => {
    expect(wrappedLineCount('x'.repeat(25), 10)).toBe(3);
    expect(wrappedLineCount(`${'x'.repeat(20)} ab`, 10)).toBe(3);
    expect(wrappedLineCount(`${'x'.repeat(25)} ab`, 10)).toBe(3);
  });
});

describe('measureScreenplayLength', () => {
  it('counts each element in standard layout', () => {
    const measured = measureScreenplayLength([
      scene('one', [
        { id: 'a', type: 'action', text: words(13) },
        { id: 't', type: 'transition', text: 'CUT TO:' },
        { id: 'n', type: 'note', text: words(40) },
        { id: 'l', type: 'lyrics', text: words(8) },
      ]),
      scene('two', [
        {
          id: 'd',
          type: 'dialogue',
          characterName: 'MARA',
          extensions: [],
          parts: [
            { id: 'p', type: 'parenthetical', text: '(quietly, to herself)' },
            { id: 's', type: 'speech', text: words(8) },
          ],
        },
        {
          id: 'dd',
          type: 'dualDialogue',
          left: { id: 'l1', characterName: 'MARA', extensions: [], parts: [{ id: 'ls', type: 'speech', text: words(6) }] },
          right: { id: 'r1', characterName: 'ELIAS', extensions: [], parts: [{ id: 'rs', type: 'speech', text: 'No.' }] },
        },
      ]),
    ]);

    // one: heading 2 + action (64 chars → 2 lines) 3 + transition 2 + note 0 + lyrics (39 chars at 35 → 2) 3
    // two: heading 2 + dialogue (cue 1 + parenthetical 1 + speech 2 + blank 1) 5 + dual (cue 1 + 2 + blank 1) 4
    expect(measured.scenes.map((entry) => entry.lines)).toEqual([10, 11]);
    expect(measured.totalLines).toBe(21);
    expect(measured.estimatedMinutes).toBeCloseTo(21 / 55);
    expect(measured.scenes[0]).toMatchObject({ sceneId: 'one', startShare: 0 });
    expect(measured.scenes[0]!.share).toBeCloseTo(10 / 21);
    expect(measured.scenes[1]!.startShare).toBeCloseTo(10 / 21);
    expect(measured.scenes[1]!.share).toBeCloseTo(11 / 21);
  });

  it('counts empty text elements as nothing', () => {
    const measured = measureScreenplayLength([
      scene('one', [
        { id: 'a', type: 'action', text: '   ' },
        { id: 't', type: 'transition', text: '' },
      ]),
    ]);
    expect(measured.scenes[0]!.lines).toBe(2);
  });

  it('measures no Scenes as zero length', () => {
    expect(measureScreenplayLength([])).toEqual({ totalLines: 0, estimatedMinutes: 0, scenes: [] });
  });
});
