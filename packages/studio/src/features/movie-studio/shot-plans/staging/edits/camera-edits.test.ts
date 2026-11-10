import { describe, expect, it } from 'vitest';
import { fictionalStaging } from '../staging-fixtures';
import { addFixedCamera, cameraUses, deleteCamera, duplicateCamera, renameCamera, setCameraFullLength } from './camera-edits';
import { addCoverage } from './coverage-edits';

const view = { position: [1.234, 1.6, 4.567] as [number, number, number], aim: [0, 1.2, 0] as [number, number, number], lens: 41.4 };

describe('camera edits', () => {
  it('adds a fixed camera from a view with the next free number', () => {
    const { staging, cameraKey } = addFixedCamera(fictionalStaging(), view);
    expect(cameraKey).toBe('camera-3');
    expect(staging.cameras.at(-1)).toEqual({
      key: 'camera-3', label: 'Camera 3', lens: 41, placement: { kind: 'fixed', position: [1.23, 1.6, 4.57], aim: [0, 1.2, 0] }, marks: [],
    });
    expect(addFixedCamera(staging, view).staging.cameras.at(-1)!.label).toBe('Camera 4');
  });

  it('duplicates and renames a camera', () => {
    const { staging, cameraKey } = duplicateCamera(fictionalStaging(), 'follow', view);
    expect(staging.cameras.at(-1)).toMatchObject({ key: 'follow-copy', label: 'Follow copy', placement: { kind: 'fixed' } });
    expect(renameCamera(staging, cameraKey, ' Crane ').cameras.at(-1)!.label).toBe('Crane');
    expect(renameCamera(staging, cameraKey, '  ')).toBe(staging);
  });

  it('deletes only a camera no cut or look uses, with its extra coverage', () => {
    const base = fictionalStaging();
    expect(cameraUses(base, 'wide')).toEqual({ cuts: 2, looks: 0 });
    expect(deleteCamera(base, 'wide')).toBe(base);
    const { staging, cameraKey } = addFixedCamera(base, view);
    const covered = addCoverage(staging, cameraKey, { startFrame: 10, endFrame: 20 });
    const deleted = deleteCamera(covered, cameraKey);
    expect(deleted.cameras.map((camera) => camera.key)).toEqual(['wide', 'follow']);
    expect(deleted.coverage).toBeUndefined();
    const looking = { ...covered, extras: covered.extras.map((extra) => ({ ...extra, marks: extra.marks.map((mark) => ({ ...mark, lookAt: { kind: 'camera' as const, key: cameraKey } })) })) };
    expect(cameraUses(looking, cameraKey)).toEqual({ cuts: 0, looks: 1 });
    expect(deleteCamera(looking, cameraKey)).toBe(looking);
  });

  it('turns full length on for a camera and removes the field when off', () => {
    const on = setCameraFullLength(fictionalStaging(), 'follow', true);
    expect(on.cameras.map((camera) => camera.fullLength)).toEqual([undefined, true]);
    const off = setCameraFullLength(on, 'follow', false);
    expect(off.cameras[1]).not.toHaveProperty('fullLength');
    expect(off.cameras[0]).toBe(on.cameras[0]);
  });
});
