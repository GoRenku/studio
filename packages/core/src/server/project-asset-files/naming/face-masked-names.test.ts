import { describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../../client/index.js';
import { faceMaskedPathFor, faceMaskedSourcePath } from './face-masked-names.js';

const at = (value: string) => value as ProjectRelativePath;

describe('face-masked copy names', () => {
  it('places the copy next to its source with the same extension', () => {
    expect(faceMaskedPathFor(at('cast/ottavio/costume-sheet-g003.png')))
      .toBe('cast/ottavio/costume-sheet-g003.face-masked.png');
    expect(faceMaskedSourcePath(at('cast/ottavio/costume-sheet-g003.face-masked.png')))
      .toBe('cast/ottavio/costume-sheet-g003.png');
  });

  it('keeps dots in folder and file names', () => {
    const source = at('scenes/01.a/hero.v2.webp');
    const copy = faceMaskedPathFor(source)!;
    expect(copy).toBe('scenes/01.a/hero.v2.face-masked.webp');
    expect(faceMaskedSourcePath(copy)).toBe(source);
  });

  it('refuses names that cannot follow the rule', () => {
    expect(faceMaskedPathFor(at('cast/a/sheet.face-masked.png'))).toBeNull();
    expect(faceMaskedPathFor(at('cast/a/sheet'))).toBeNull();
    expect(faceMaskedSourcePath(at('cast/a/sheet.png'))).toBeNull();
    expect(faceMaskedSourcePath(at('cast/a/.face-masked.png'))).toBeNull();
  });
});
