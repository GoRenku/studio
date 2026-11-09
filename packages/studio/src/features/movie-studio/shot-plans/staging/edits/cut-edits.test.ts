import { describe, expect, it } from 'vitest';
import { fictionalStaging } from '../staging-fixtures';
import { cutToCamera, deleteCut, moveCut, renameCut, setCutCamera } from './cut-edits';

describe('cut edits', () => {
  it('cuts to a camera at the playhead and changes the camera of a cut already there, keeping its name', () => {
    const cut = cutToCamera(fictionalStaging(), 'follow', 150);
    expect(cut.cuts.map((entry) => [entry.frame, entry.camera])).toEqual([[0, 'wide'], [24, 'follow'], [120, 'wide'], [150, 'follow']]);
    const named = renameCut(cut, 'walk', '  The walk  ');
    expect(cutToCamera(named, 'wide', 24).cuts[1]).toEqual({ id: 'walk', frame: 24, camera: 'wide', label: 'The walk' });
    expect(setCutCamera(named, 'walk', 'wide').cuts[1]).toMatchObject({ camera: 'wide', label: 'The walk' });
    expect(renameCut(named, 'walk', ' ').cuts[1]).toEqual({ id: 'walk', frame: 24, camera: 'follow' });
  });

  it('moves a cut between its neighbours and never moves the first cut', () => {
    const staging = fictionalStaging();
    expect(moveCut(staging, 'walk', 60).cuts[1]!.frame).toBe(60);
    expect(moveCut(staging, 'walk', 500).cuts[1]!.frame).toBe(119);
    expect(moveCut(staging, 'walk', -4).cuts[1]!.frame).toBe(1);
    expect(moveCut(staging, 'back', 900).cuts[2]!.frame).toBe(239);
    expect(moveCut(staging, 'open', 10)).toBe(staging);
  });

  it('deletes a cut so the shot before runs on, but keeps the first cut', () => {
    const staging = fictionalStaging();
    expect(deleteCut(staging, 'walk').cuts.map((cut) => cut.id)).toEqual(['open', 'back']);
    expect(deleteCut(staging, 'open').cuts.map((cut) => cut.id)).toEqual(['open', 'walk', 'back']);
  });
});
