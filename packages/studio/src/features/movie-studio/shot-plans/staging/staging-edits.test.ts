import { describe, expect, it } from 'vitest';
import { fictionalStaging } from './staging-fixtures';
import { cutToCamera, makeFigureMarkTheStart, removeCut, setCameraFields, setFigureMarkFields, startCameraMove } from './staging-edits';

describe('staging edits', () => {
  it('adds a mark at the playhead in frame order with a unique id', () => {
    const next = setFigureMarkFields(fictionalStaging(), 'cast:cast_ferryman', 72, { arms: 'point' });
    const marks = next.cast[0]!.marks;
    expect(marks.map((mark) => mark.frame)).toEqual([0, 48, 72, 96]);
    expect(marks[2]).toEqual({ id: 'mark-72', frame: 72, arms: 'point' });
  });

  it('edits the mark already at the playhead and clears fields set to undefined', () => {
    const staging = setFigureMarkFields(fictionalStaging(), 'cast:cast_ferryman', 48, { cue: 'He stops at the rail.' });
    expect(staging.cast[0]!.marks[1]).toEqual({ id: 'ferryman-walk', frame: 48, position: [0, -4], cue: 'He stops at the rail.' });
    const cleared = setFigureMarkFields(staging, 'cast:cast_ferryman', 48, { cue: undefined });
    expect(cleared.cast[0]!.marks[1]).toEqual({ id: 'ferryman-walk', frame: 48, position: [0, -4] });
  });

  it('changes how a figure starts when the playhead is at or before its first mark', () => {
    const leaning = setFigureMarkFields(fictionalStaging(), 'extra:lantern-keeper', 0, { torso: 'lean' });
    expect(leaning.extras[0]!.marks).toEqual([expect.objectContaining({ id: 'keeper-start', frame: 0, torso: 'lean' })]);
    const late = { ...fictionalStaging(), extras: [{ ...fictionalStaging().extras[0]!, marks: [{ id: 'keeper-start', frame: 10, position: [2, -4] as [number, number] }] }] };
    const turned = setFigureMarkFields(late, 'extra:lantern-keeper', 4, { facing: 30 });
    expect(turned.extras[0]!.marks).toEqual([{ id: 'keeper-start', frame: 10, position: [2, -4], facing: 30 }]);
  });

  it('makes a later change the start and keeps its cue where it was', () => {
    const changed = setFigureMarkFields(fictionalStaging(), 'cast:cast_ferryman', 72, { arms: 'point', blendFrames: 10, cue: 'He points at the far bank.' });
    const started = makeFigureMarkTheStart(changed, 'cast:cast_ferryman', 'mark-72');
    expect(started.cast[0]!.marks[0]).toMatchObject({ id: 'ferryman-start', frame: 0, arms: 'point' });
    expect(started.cast[0]!.marks[0]).not.toHaveProperty('blendFrames');
    expect(started.cast[0]!.marks.find((mark) => mark.frame === 72)).toEqual({ id: 'mark-72', frame: 72, cue: 'He points at the far bank.' });
  });

  it('keeps facing and turn-to exclusive on one mark', () => {
    const turned = setFigureMarkFields(fictionalStaging(), 'extra:lantern-keeper', 0, { turnTo: { kind: 'cast', castMemberId: 'cast_ferryman' } });
    expect(turned.extras[0]!.marks[0]).not.toHaveProperty('facing');
    const faced = setFigureMarkFields(turned, 'extra:lantern-keeper', 0, { facing: 45 });
    expect(faced.extras[0]!.marks[0]).toMatchObject({ facing: 45 });
    expect(faced.extras[0]!.marks[0]).not.toHaveProperty('turnTo');
  });

  it('replaces facing when a turn-to becomes the start, and replaces turn-to with facing', () => {
    const target = { kind: 'cast' as const, castMemberId: 'cast_ferryman' };
    const turned = setFigureMarkFields(fictionalStaging(), 'extra:lantern-keeper', 72, { turnTo: target });
    const started = makeFigureMarkTheStart(turned, 'extra:lantern-keeper', 'lantern-keeper-72');
    expect(started.extras[0]!.marks[0]).toMatchObject({ turnTo: target });
    expect(started.extras[0]!.marks[0]).not.toHaveProperty('facing');
    const faced = setFigureMarkFields(started, 'extra:lantern-keeper', 96, { facing: 45 });
    const restarted = makeFigureMarkTheStart(faced, 'extra:lantern-keeper', 'lantern-keeper-96');
    expect(restarted.extras[0]!.marks[0]).toMatchObject({ facing: 45 });
    expect(restarted.extras[0]!.marks[0]).not.toHaveProperty('turnTo');
  });

  it('moves a still camera itself and a moving camera through its marks', () => {
    const still = setCameraFields(fictionalStaging(), 'follow', 10, { lens: 40 });
    expect(still.cameras[1]).toMatchObject({ lens: 40, marks: [] });
    const unmoved = { ...fictionalStaging(), cameras: [{ ...fictionalStaging().cameras[0]!, marks: [] }] };
    const placed = setCameraFields(unmoved, 'wide', 50, { position: [1, 2, 5] });
    expect(placed.cameras[0]).toMatchObject({ placement: { position: [1, 2, 5] }, marks: [] });
    const moving = startCameraMove(unmoved, 'wide', 50, { position: [0, 2, 6], aim: [0, 1, 0], lens: 30 });
    expect(moving.cameras[0]!.marks).toEqual([{ id: 'wide-50', frame: 50, position: [0, 2, 6], aim: [0, 1, 0], lens: 30 }]);
  });

  it('cuts to a camera at the playhead and never removes the first cut', () => {
    const cut = cutToCamera(fictionalStaging(), 'follow', 150);
    expect(cut.cuts.map((entry) => [entry.frame, entry.camera])).toEqual([[0, 'wide'], [24, 'follow'], [120, 'wide'], [150, 'follow']]);
    const replaced = cutToCamera(cut, 'wide', 24);
    expect(replaced.cuts[1]).toEqual({ id: 'walk', frame: 24, camera: 'wide' });
    expect(removeCut(replaced, 'open').cuts[0]!.id).toBe('open');
  });
});
