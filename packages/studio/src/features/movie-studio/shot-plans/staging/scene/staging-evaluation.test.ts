import { describe, expect, it } from 'vitest';
import { fictionalResolved } from '../staging-fixtures';
import { createStagingEvaluator } from './staging-evaluation';
import { setFigureMarkFields } from '../staging-edits';
import { BODY_POSES, figureDimensions } from './stand-in-poses';

describe('staging evaluation', () => {
  const evaluator = createStagingEvaluator(fictionalResolved());
  const ferryman = (frame: number) => evaluator.evaluate(frame).figures.get('cast:cast_ferryman')!;

  it('walks into a position mark and arrives at its frame', () => {
    expect(ferryman(0)).toMatchObject({ x: 0, z: 0, moving: false });
    const halfway = ferryman(24);
    expect(halfway.moving).toBe(true);
    expect(halfway.z).toBeCloseTo(-2, 5);
    expect(ferryman(48)).toMatchObject({ z: -4, moving: false });
    expect(ferryman(200).z).toBe(-4);
  });

  it('faces the way it walks, then holds that facing', () => {
    expect(ferryman(24).facing).toBeCloseTo(0, 3);
    expect(ferryman(80).facing).toBeCloseTo(0, 3);
  });

  it('completes a pose change at its mark, blending in just before it', () => {
    const standing = BODY_POSES.stand(figureDimensions(1.8)).pelvisY;
    const seated = BODY_POSES.sit(figureDimensions(1.8)).pelvisY;
    expect(ferryman(72).pelvisY).toBeCloseTo(standing, 5);
    expect(ferryman(84).pelvisY).toBeGreaterThan(seated);
    expect(ferryman(84).pelvisY).toBeLessThan(standing);
    expect(ferryman(96)).toMatchObject({ body: 'sit' });
    expect(ferryman(96).pelvisY).toBeCloseTo(seated, 5);
  });

  it('completes a turn at its mark', () => {
    const staging = setFigureMarkFields(fictionalResolved().staging, 'extra:lantern-keeper', 120, { facing: 0, blendFrames: 24 });
    const keeper = (frame: number) => createStagingEvaluator(fictionalResolved(staging)).evaluate(frame).figures.get('extra:lantern-keeper')!;
    expect(keeper(96).facing).toBeCloseTo(Math.PI / 2, 3);
    expect(keeper(108).facing).toBeGreaterThan(0.1);
    expect(keeper(120).facing).toBeCloseTo(0, 3);
  });

  it('holds omitted pose defaults until the first later blend starts', () => {
    const staging = setFigureMarkFields(fictionalResolved().staging, 'extra:lantern-keeper', 72, { body: 'sit', torso: 'lean', arms: 'point', blendFrames: 24 });
    const changed = createStagingEvaluator(fictionalResolved(staging));
    const keeper = (frame: number) => changed.evaluate(frame).figures.get('extra:lantern-keeper')!;
    for (const frame of [0, 36, 48]) {
      expect(keeper(frame)).toEqual(evaluator.evaluate(frame).figures.get('extra:lantern-keeper'));
    }
    expect(keeper(60).pelvisY).not.toBeCloseTo(keeper(48).pelvisY);
    expect(keeper(72)).toMatchObject({ body: 'sit', torsoPose: 'lean', arms: 'point' });
    expect(keeper(120)).toMatchObject({ body: 'sit', torsoPose: 'lean', arms: 'point' });
  });

  it('holds default gaze until a later look-at blend and allows clearing it', () => {
    const initial = setFigureMarkFields(fictionalResolved().staging, 'extra:lantern-keeper', 0, { lookAt: undefined });
    const staging = setFigureMarkFields(initial, 'extra:lantern-keeper', 72, { lookAt: { kind: 'cast', castMemberId: 'cast_ferryman' }, blendFrames: 24 });
    const baseline = createStagingEvaluator(fictionalResolved(initial));
    const changed = createStagingEvaluator(fictionalResolved(staging));
    const head = (frame: number) => changed.evaluate(frame).figures.get('extra:lantern-keeper')!.head;
    expect(head(0)).toEqual(baseline.evaluate(0).figures.get('extra:lantern-keeper')!.head);
    expect(head(36)).toEqual(head(0));
    expect(head(48)).toEqual(head(0));
    expect(head(60)).not.toEqual(head(0));
    expect(head(72)).not.toEqual(head(60));
    const cleared = setFigureMarkFields(staging, 'extra:lantern-keeper', 120, { lookAt: null, blendFrames: 24 });
    expect(createStagingEvaluator(fictionalResolved(cleared)).evaluate(120).figures.get('extra:lantern-keeper')!.head).toEqual(head(0));
  });

  it('turns the head toward what a figure looks at', () => {
    const keeper = evaluator.evaluate(48).figures.get('extra:lantern-keeper')!;
    // The keeper faces west (90°); the ferryman stands to the west, so the head looks almost straight ahead.
    expect(Math.abs(keeper.head[1])).toBeLessThan(0.2);
    const early = evaluator.evaluate(0).figures.get('extra:lantern-keeper')!;
    expect(Math.abs(early.head[1])).toBeGreaterThan(0.2);
  });

  it('follows its subjects and travels between camera marks', () => {
    expect(evaluator.evaluate(48).cameras.get('follow')).toMatchObject({ position: [0, 3, 1], aim: [0, 1, -5] });
    expect(evaluator.cameraPose('wide', 100)).toMatchObject({ position: [0, 2, 6], lens: 30 });
    expect(evaluator.cameraPose('wide', 144).position[2]).toBeCloseTo(4.5, 5);
    expect(evaluator.cameraPose('wide', 200)).toMatchObject({ position: [0, 2, 3], lens: 50 });
  });

  it('switches the recording camera at each cut and nods only the speaker', () => {
    expect(evaluator.evaluate(0).cutCamera).toBe('wide');
    expect(evaluator.evaluate(23).cutCamera).toBe('wide');
    expect(evaluator.evaluate(24).cutCamera).toBe('follow');
    expect(evaluator.evaluate(130).cutCamera).toBe('wide');
    expect(evaluator.evaluate(40).speaking).toEqual(new Set(['cast:cast_ferryman']));
    expect(evaluator.evaluate(60).speaking.size).toBe(0);
  });

  it('unrolls an image card between its marks', () => {
    expect(evaluator.evaluate(0).objects.get('dressing:chart')!.unroll).toBe(0);
    expect(evaluator.evaluate(12).objects.get('dressing:chart')!.unroll).toBeCloseTo(0.5, 5);
    expect(evaluator.evaluate(30).objects.get('dressing:chart')!.unroll).toBe(1);
  });
});
