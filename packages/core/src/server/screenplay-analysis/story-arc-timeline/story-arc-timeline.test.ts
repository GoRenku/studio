import { describe, expect, it } from 'vitest';
import type {
  AudienceQuestion,
  ScreenplayAnalysis,
  ScreenplayAnalysisBeatRole,
  StoryLineLevel,
} from '../../../client/screenplay-analysis/model.js';
import type { Scene } from '../../../client/screenplay/model.js';
import { buildStoryArcTimeline } from './story-arc-timeline.js';

/** 52 action lines: with the heading and the blank line, one 55-line page, about one minute. */
const ONE_MINUTE_OF_ACTION = Array.from({ length: 52 * 12 }, () => 'abcd').join(' ');

const sceneIds = Array.from({ length: 10 }, (_, index) => `scene_${index}`);

function scene(id: string): Scene {
  return { id, heading: `INT. ROOM - DAY`, blocks: [{ id: `${id}_action`, type: 'action', text: ONE_MINUTE_OF_ACTION }] };
}

const critique = { summary: 'Clear.', evidence: [], suggestions: [] };

const LEVELS: StoryLineLevel[] = ['good', 'bad', 'bad', 'bad', 'bad', 'worse', 'worse', 'worst', 'worst', 'bad'];
const STILL = new Set(['scene_0', 'scene_3', 'scene_4']);
const BEAT_SCENES: Record<ScreenplayAnalysisBeatRole, number> = {
  hook: 0,
  incitingIncident: 1,
  firstPlotPoint: 2,
  firstPinchPoint: 3,
  midpoint: 5,
  secondPinchPoint: 6,
  secondPlotPoint: 7,
  climax: 8,
  resolution: 9,
};

function analysis(questions: AudienceQuestion[] = QUESTIONS): ScreenplayAnalysis {
  return {
    structureModel: 'threeAct',
    title: 'Ten Scenes',
    summary: 'A worked example.',
    storyLine: {
      castMemberId: 'cast_will',
      centralValue: 'Knowing his father',
      levelNames: { good: 'understanding', bad: 'distance', worse: 'estrangement', worst: 'losing him a stranger' },
      startLevel: 'good',
    },
    actSegments: [
      { role: 'actOne', title: 'One', synopsis: 'One.', sceneIds: sceneIds.slice(0, 2), critique },
      { role: 'actTwo', title: 'Two', synopsis: 'Two.', sceneIds: sceneIds.slice(2, 8), critique },
      { role: 'actThree', title: 'Three', synopsis: 'Three.', sceneIds: sceneIds.slice(8), critique },
    ],
    keyBeats: (Object.keys(BEAT_SCENES) as ScreenplayAnalysisBeatRole[]).map((key) => ({
      key,
      label: key,
      sceneId: sceneIds[BEAT_SCENES[key]],
      synopsis: key,
      critique,
    })),
    sceneAnalyses: sceneIds.map((sceneId, index) => ({
      sceneId,
      synopsis: sceneId,
      turn: {
        valueAtStake: 'trust',
        before: 'positive',
        after: STILL.has(sceneId) ? 'positive' : 'negative',
        reason: 'Because.',
      },
      storyLineLevel: LEVELS[index]!,
      critique,
    })),
    audienceQuestions: questions,
    suggestedScenes: [],
  };
}

const QUESTIONS: AudienceQuestion[] = [
  { key: 'father', question: 'Will he know his father?', isMain: true, raisedInSceneId: 'scene_0', answeredInSceneId: 'scene_8', answer: 'Yes.' },
  { key: 'witch', question: 'What did he see in the eye?', isMain: false, raisedInSceneId: 'scene_1' },
  { key: 'ring', question: 'Whose ring is it?', isMain: false, raisedInSceneId: 'scene_2', answeredInSceneId: 'scene_2', answer: 'Hers.' },
];

const CAST = [{ id: 'cast_will', name: 'Will Bloom' }];

describe('buildStoryArcTimeline', () => {
  it('places Scenes, acts, beats and questions by their share of the screenplay', () => {
    const timeline = buildStoryArcTimeline({ analysis: analysis(), scenes: sceneIds.map(scene), castMembers: CAST });

    expect(timeline.estimatedMinutes).toBeCloseTo(10);
    expect(timeline.storyLine).toMatchObject({ castMemberId: 'cast_will', castMemberName: 'Will Bloom' });
    expect(timeline.scenes.map((entry) => Math.round(entry.startPercent))).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
    expect(timeline.scenes.map((entry) => entry.turns)).toEqual([false, true, true, false, false, true, true, true, true, true]);
    expect(timeline.acts.map((act) => [act.role, Math.round(act.startPercent), Math.round(act.endPercent)]))
      .toEqual([['actOne', 0, 20], ['actTwo', 20, 80], ['actThree', 80, 100]]);

    const offsets = Object.fromEntries(timeline.beats.map((beat) => [beat.key, Number(beat.offsetMinutes.toFixed(2))]));
    expect(timeline.beats.map((beat) => beat.key)).toEqual(Object.keys(BEAT_SCENES));
    expect(offsets).toMatchObject({ hook: 0, incitingIncident: 0, firstPinchPoint: -0.5, resolution: -0.7, climax: 0 });

    expect(timeline.questions.map((question) => [question.key, Math.round(question.startPercent), Math.round(question.endPercent), question.answered]))
      .toEqual([['father', 0, 90, true], ['witch', 10, 100, false], ['ring', 20, 30, true]]);
    expect(timeline.openQuestionCounts.map((step) => step.count)).toEqual([1, 2, 3, 2, 1]);
    expect(timeline.peakOpenQuestionCount).toBe(3);
  });

  it('finds the places worth a look, in order along the film', () => {
    const { notes } = buildStoryArcTimeline({ analysis: analysis(), scenes: sceneIds.map(scene), castMembers: CAST });

    expect(notes.map((note) => [note.kind, note.tone])).toEqual([
      ['scenesWithoutChange', 'worthALook'],
      ['beatOutsideRange', 'worthALook'],
      ['storyLineHold', 'worthALook'],
      ['scenesWithoutChange', 'worthALook'],
      ['actProportions', 'passes'],
      ['questionNeverAnswered', 'worthALook'],
      ['questionSilence', 'worthALook'],
      ['storyLineReachesWorst', 'passes'],
      ['mainQuestionAnswered', 'passes'],
      ['beatOutsideRange', 'worthALook'],
    ]);
    expect(notes).toContainEqual(expect.objectContaining({
      kind: 'storyLineHold',
      firstSceneId: 'scene_2',
      lastSceneId: 'scene_4',
      minutes: expect.closeTo(3),
    }));
    expect(notes).toContainEqual(expect.objectContaining({ kind: 'storyLineReachesWorst', sceneId: 'scene_7' }));
    expect(notes).toContainEqual(expect.objectContaining({
      kind: 'mainQuestionAnswered',
      questionKey: 'father',
      sceneId: 'scene_8',
      climaxSceneId: 'scene_8',
    }));
    expect(notes).toContainEqual(expect.objectContaining({
      kind: 'scenesWithoutChange',
      firstSceneId: 'scene_3',
      lastSceneId: 'scene_4',
      minutes: expect.closeTo(2),
    }));
  });

  it('groups the beats beyond the three furthest out and passes when every beat is in range', () => {
    const late = analysis();
    late.keyBeats = late.keyBeats.map((beat) => ({ ...beat, sceneId: 'scene_9' }));
    const lateNotes = buildStoryArcTimeline({ analysis: late, scenes: sceneIds.map(scene), castMembers: CAST }).notes;
    expect(lateNotes.filter((note) => note.kind === 'beatOutsideRange')).toHaveLength(3);
    expect(lateNotes).toContainEqual(expect.objectContaining({
      kind: 'beatsSlightlyOutside',
      tone: 'forInformation',
      beats: expect.arrayContaining([expect.objectContaining({ beat: 'secondPlotPoint' })]),
    }));

    const inRange = analysis();
    inRange.keyBeats = inRange.keyBeats.map((beat) =>
      beat.key === 'firstPinchPoint' ? { ...beat, sceneId: 'scene_4' } : beat.key === 'resolution' ? { ...beat, sceneId: undefined } : beat);
    expect(buildStoryArcTimeline({ analysis: inRange, scenes: sceneIds.map(scene), castMembers: CAST }).notes)
      .toContainEqual({ kind: 'beatsAllInRange', tone: 'passes' });
  });

  it('draws Scenes added after the analysis as not analysed and leaves out questions on removed Scenes', () => {
    const current = [...sceneIds.slice(0, 5).map(scene), scene('scene_new'), ...sceneIds.slice(5, 9).map(scene)];
    const timeline = buildStoryArcTimeline({
      analysis: analysis([
        ...QUESTIONS,
        { key: 'gone', question: 'What happens at the end?', isMain: false, raisedInSceneId: 'scene_9' },
      ]),
      scenes: current,
      castMembers: [],
    });

    expect(timeline.storyLine.castMemberName).toBeNull();
    expect(timeline.scenes[5]).toMatchObject({ sceneId: 'scene_new', turns: null, storyLineLevel: 'bad' });
    expect(timeline.questions.map((question) => question.key)).toEqual(['father', 'witch', 'ring']);
    expect(timeline.beats.find((beat) => beat.key === 'resolution')).toMatchObject({ sceneId: null, positionPercent: null, offsetMinutes: 0 });
    expect(timeline.notes.at(-1)).toEqual({ kind: 'questionsNeedReanalysis', tone: 'forInformation', questionKeys: ['gone'] });
  });

  it('notes a story line that never reaches its worst level', () => {
    const mild = analysis();
    mild.sceneAnalyses = mild.sceneAnalyses.map((entry) =>
      entry.storyLineLevel === 'worst' ? { ...entry, storyLineLevel: 'worse' } : entry);
    expect(buildStoryArcTimeline({ analysis: mild, scenes: sceneIds.map(scene), castMembers: CAST }).notes)
      .toContainEqual({ kind: 'storyLineNeverReachesWorst', tone: 'worthALook', lowestLevel: 'worse' });
  });
});
