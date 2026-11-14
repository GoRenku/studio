import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isHiddenByChanges, readLayerChanges } from './layer-changes.js';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-layer-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

/** Writes a change layer the way fuse-overlayfs leaves it (seen in the sandbox image on 13 November). */
async function layer(files: Record<string, string>): Promise<string> {
  for (const [relativePath, content] of Object.entries(files)) {
    await fs.mkdir(path.join(root, path.dirname(relativePath)), { recursive: true });
    await fs.writeFile(path.join(root, relativePath), content);
  }
  return root;
}

describe('change layer', () => {
  it('reads created and changed files, deleted or moved-away paths and replaced folders', async () => {
    const changes = await readLayerChanges(await layer({
      'cast/ada.md': 'ada v2',
      'cast/cara.md': 'new',
      'cast/.wh.ben.md': '',
      'inspiration/.wh.moodA': '',
      'inspiration/moodB/.wh..wh..opq': '',
      'inspiration/moodB/two.png': 'two',
    }));
    expect(changes.files.map((file) => file.path).sort()).toEqual(['cast/ada.md', 'cast/cara.md', 'inspiration/moodB/two.png']);
    expect(changes.removed.sort()).toEqual(['cast/ben.md', 'inspiration/moodA']);
    expect(changes.replacedFolders).toEqual(['inspiration/moodB']);
  });

  it('has no changes for a project the wake never touched', async () => {
    expect(await readLayerChanges(path.join(root, 'untouched'))).toEqual({ files: [], removed: [], replacedFolders: [] });
  });

  it('hides saved paths under deleted and replaced folders, and nothing else', () => {
    const changes = { removed: ['cast/ben.md', 'inspiration/moodA'], replacedFolders: ['inspiration/moodB'] };
    expect(isHiddenByChanges('cast/ben.md', changes)).toBe(true);
    expect(isHiddenByChanges('inspiration/moodA/one.png', changes)).toBe(true);
    expect(isHiddenByChanges('inspiration/moodB/old.png', changes)).toBe(true);
    expect(isHiddenByChanges('cast/ben.md.bak', changes)).toBe(false);
    expect(isHiddenByChanges('inspiration/moodAB/one.png', changes)).toBe(false);
  });
});
