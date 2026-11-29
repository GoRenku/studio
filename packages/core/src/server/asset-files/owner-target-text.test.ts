import { describe, expect, it } from 'vitest';
import { parseAssetFileOwnerText, parseAssetFileSelectionTargetText } from './owner-target-text.js';

describe('Asset owner and selection target text', () => {
  it('parses the public Beat owner and selection syntax', () => {
    expect(parseAssetFileOwnerText('beat:scene_1:beat_2')).toEqual({ kind: 'sceneBeat', sceneId: 'scene_1', beatId: 'beat_2' });
    expect(parseAssetFileSelectionTargetText('beat:scene_1:beat_2')).toEqual({ kind: 'sceneBeat', sceneId: 'scene_1', beatId: 'beat_2' });
    expect(() => parseAssetFileOwnerText('sceneBeat:scene_1:beat_2')).toThrow(expect.objectContaining({ code: 'CORE_ASSET_OWNER_TEXT_INVALID' }));
  });

  it('parses every owner prefix', () => {
    expect(['project', 'cast:a', 'location:a', 'prop:a', 'scene:a', 'lookbook:a', 'shot:a', 'inspirationFolder:a'].map(parseAssetFileOwnerText))
      .toEqual([
        { kind: 'project' }, { kind: 'castMember', id: 'a' }, { kind: 'location', id: 'a' }, { kind: 'prop', id: 'a' },
        { kind: 'scene', id: 'a' }, { kind: 'lookbook', id: 'a' }, { kind: 'shot', id: 'a' }, { kind: 'inspirationFolder', id: 'a' },
      ]);
    for (const value of ['cast:', 'toString:a', 'cast:a:b', 'castMember:a', '']) {
      expect(() => parseAssetFileOwnerText(value), value).toThrow(expect.objectContaining({ code: 'CORE_ASSET_OWNER_TEXT_INVALID' }));
    }
  });

  it('parses the Location World, Cast Look, Cast Costume and Project Cover selection targets', () => {
    expect(parseAssetFileSelectionTargetText('location-world:location_gate')).toEqual({ kind: 'locationWorld', id: 'location_gate' });
    expect(parseAssetFileSelectionTargetText('look:cast_look_a')).toEqual({ kind: 'castLook', id: 'cast_look_a' });
    expect(parseAssetFileSelectionTargetText('costume:cast_costume_a')).toEqual({ kind: 'castCostume', id: 'cast_costume_a' });
    expect(parseAssetFileSelectionTargetText('project')).toEqual({ kind: 'project' });
  });

  it('refuses owners that have no selection', () => {
    for (const value of ['scene:scene_1', 'inspirationFolder:folder_1', 'look:', 'nonsense']) {
      expect(() => parseAssetFileSelectionTargetText(value), value).toThrow(expect.objectContaining({ code: 'CORE_ASSET_SELECTION_TARGET_INVALID' }));
    }
  });
});
