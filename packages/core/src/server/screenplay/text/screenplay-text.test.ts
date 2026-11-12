import { describe, expect, it } from 'vitest';
import type { Scene, Screenplay } from '../../../client/screenplay/index.js';
import { renderScreenplayText } from './screenplay-text.js';

function scene(id: string, productionNumber: string | undefined, heading: string, blocks: Scene['blocks']): Scene {
  return { id, ...(productionNumber ? { productionNumber } : {}), heading, blocks };
}

function line(id: string, characterName: string, text: string): Scene['blocks'][number] {
  return { id, type: 'dialogue', characterName, extensions: [], parts: [{ id: `${id}_speech`, type: 'speech', text }] };
}

/** Five Scenes; 2A sits between 2 and 3, and the last Scene has no number yet. */
function screenplay(): Screenplay {
  const scenes = [
    scene('scene_one', '1', 'EXT. HARBOR - DAWN', [
      { id: 'action_one', type: 'action', text: 'ADA steps off the ferry. ADAM waves.' },
      line('line_one', 'BEN', 'You came back.'),
    ]),
    scene('scene_two', '2', 'INT. ADA\'S ROOM - NIGHT', [{ id: 'action_two', type: 'action', text: 'The lamp burns low.' }]),
    scene('scene_two_a', '2A', 'EXT. MARKET - DAY', [
      { id: 'dual', type: 'dualDialogue',
        left: { id: 'left', characterName: 'BEN', extensions: [], parts: [{ id: 'left_speech', type: 'speech', text: 'Rope!' }] },
        right: { id: 'right', characterName: 'ADA', extensions: ['O.S.'], parts: [{ id: 'right_speech', type: 'speech', text: 'Here.' }] } },
    ]),
    scene('scene_three', '3', 'INT. TOWER - NIGHT', [
      { id: 'action_three', type: 'action', text: 'Ada climbs.' },
      { id: 'shot_three', type: 'shot', text: 'CLOSE ON ADA' },
    ]),
    scene('scene_four', undefined, 'EXT. DOCKS - DUSK', [line('line_four', 'ADA', 'We keep going.')]),
  ];
  return {
    opening: [{ id: 'opening', type: 'titleCard', text: 'THE HARBOR' }],
    scenes,
    sections: [],
    structure: scenes.map((value, position) => ({ id: `entry_${value.id}`, content: { type: 'scene', sceneId: value.id }, position })),
    references: [],
  };
}

describe('screenplay text', () => {
  it('I1: prints the whole screenplay with its opening, each heading led by its production number', () => {
    expect(renderScreenplayText({ screenplay: screenplay() })).toBe([
      'THE HARBOR',
      '1. EXT. HARBOR - DAWN\n\nADA steps off the ferry. ADAM waves.\n\nBEN\nYou came back.',
      '2. INT. ADA\'S ROOM - NIGHT\n\nThe lamp burns low.',
      '2A. EXT. MARKET - DAY\n\nBEN\nRope!\n\nADA (O.S.)\nHere.',
      '3. INT. TOWER - NIGHT\n\nAda climbs.\n\nCLOSE ON ADA',
      'EXT. DOCKS - DUSK\n\nADA\nWe keep going.',
    ].join('\n\n'));
  });

  it('I1: --scenes keeps a production-number range in screenplay order, numbered or not', () => {
    const outline = (scenes: string) => renderScreenplayText({ screenplay: screenplay(), scenes, outline: true });
    expect(outline('2-3')).toBe('2. INT. ADA\'S ROOM - NIGHT\n2A. EXT. MARKET - DAY\n3. INT. TOWER - NIGHT');
    expect(outline('2A')).toBe('2A. EXT. MARKET - DAY');
    expect(renderScreenplayText({ screenplay: screenplay(), scenes: '2' })).toBe('2. INT. ADA\'S ROOM - NIGHT\n\nThe lamp burns low.');
  });

  it('I1: --outline prints only numbers and headings', () => {
    expect(renderScreenplayText({ screenplay: screenplay(), outline: true })).toBe([
      '1. EXT. HARBOR - DAWN', '2. INT. ADA\'S ROOM - NIGHT', '2A. EXT. MARKET - DAY', '3. INT. TOWER - NIGHT', 'EXT. DOCKS - DUSK',
    ].join('\n'));
  });

  it('I1: --character keeps Scenes where the name, exactly as written, speaks or appears in a heading or action line', () => {
    const outline = (character: string, scenes?: string) => renderScreenplayText({ screenplay: screenplay(), character, scenes, outline: true });
    // Scene 3 names "Ada" in an action line and ADA only in a shot, so ADA does not match it.
    expect(outline('ADA')).toBe('1. EXT. HARBOR - DAWN\n2. INT. ADA\'S ROOM - NIGHT\n2A. EXT. MARKET - DAY\nEXT. DOCKS - DUSK');
    expect(outline('Ada')).toBe('3. INT. TOWER - NIGHT');
    expect(outline('ADAM')).toBe('1. EXT. HARBOR - DAWN');
    expect(outline('BEN', '2-3')).toBe('2A. EXT. MARKET - DAY');
    expect(outline('BEN', '2')).toBe('');
    expect(renderScreenplayText({ screenplay: screenplay(), character: 'BEN', scenes: '2A' })).toBe('2A. EXT. MARKET - DAY\n\nBEN\nRope!\n\nADA (O.S.)\nHere.');
  });

  it('fails clearly for a character no Scene features, an empty name and a range that names no current Scene', () => {
    expect(() => renderScreenplayText({ screenplay: screenplay(), character: 'MARA' })).toThrow(expect.objectContaining({ code: 'SCREENPLAY_CHARACTER_NOT_FOUND' }));
    expect(() => renderScreenplayText({ screenplay: screenplay(), character: ' ' })).toThrow(expect.objectContaining({ code: 'SCREENPLAY_TEXT_CHARACTER_INVALID' }));
    expect(() => renderScreenplayText({ screenplay: screenplay(), scenes: '3-1' })).toThrow(expect.objectContaining({
      code: 'SCREENPLAY_SCENE_RANGE_INVALID',
      issues: [expect.objectContaining({ message: 'Scene 1 comes before Scene 3.' })],
    }));
    expect(() => renderScreenplayText({ screenplay: screenplay(), scenes: '1-9' })).toThrow(expect.objectContaining({
      issues: [expect.objectContaining({ message: 'No current Scene has production number 9.' })],
    }));
  });
});
