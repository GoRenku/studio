import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agePanelRecords, temporaryPanelStateFolder } from '../testing/panel-state-folder.js';
import { createPanelMediaRegistry, panelMediaPath, panelMediaUri } from './media-registry.js';
import { PanelStateFiles } from './panel-state-files.js';
import { PANEL_RECORD_LIFETIME } from './panel-state-storage.js';

describe('panel state files', () => {
  it('keeps records across store instances, with Maps and Sets intact', () => {
    const folder = temporaryPanelStateFolder();
    new PanelStateFiles<{ seen: Set<string>; byId: Map<string, number> }>(folder, 'board', PANEL_RECORD_LIFETIME).write('session-1', { seen: new Set(['a']), byId: new Map([['x', 1]]) });
    const restored = new PanelStateFiles<{ seen: Set<string>; byId: Map<string, number> }>(folder, 'board', PANEL_RECORD_LIFETIME).read('session-1');
    expect(restored?.seen.has('a')).toBe(true);
    expect(restored?.byId.get('x')).toBe(1);
  });

  it('forgets records unused for more than a day and removes them on the next start', () => {
    const folder = temporaryPanelStateFolder();
    const files = new PanelStateFiles<{ value: number }>(folder, 'board', PANEL_RECORD_LIFETIME);
    files.write('kept', { value: 1 });
    files.write('stale', { value: 2 });
    agePanelRecords(folder, 25 * 60 * 60_000);
    expect(files.read('stale')).toBeUndefined();
    new PanelStateFiles<{ value: number }>(folder, 'board', PANEL_RECORD_LIFETIME);
    expect(fs.readdirSync(`${folder}/board`)).toEqual([]);
  });

  it('treats ids that are not plain names as missing', () => {
    const files = new PanelStateFiles<{ value: number }>(temporaryPanelStateFolder(), 'board', PANEL_RECORD_LIFETIME);
    expect(files.read('../../etc/passwd')).toBeUndefined();
    expect(() => files.write('../escape', { value: 1 })).toThrow(TypeError);
  });
});

describe('panel media ids', () => {
  it('reads back only paths this panel offered, without changing the registry', () => {
    const registry = createPanelMediaRegistry('renku-casting-board', 'session-1');
    const uri = panelMediaUri(registry, 'cast/ada/candidate.png');
    expect(panelMediaUri(registry, 'cast/ada/candidate.png')).toBe(uri);
    const mediaId = uri.split('/media/')[1]!;
    expect(panelMediaPath(registry, mediaId)).toBe('cast/ada/candidate.png');
    const forged = `${Buffer.from('.renku/project.sqlite').toString('base64url')}.${mediaId.split('.')[1]}`;
    expect(panelMediaPath(registry, forged)).toBeUndefined();
    expect(panelMediaPath(createPanelMediaRegistry('renku-casting-board', 'session-1'), mediaId)).toBeUndefined();
  });
});
