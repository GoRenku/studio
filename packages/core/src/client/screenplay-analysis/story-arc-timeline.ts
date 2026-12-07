import type {
  ScreenplayAnalysisActRole,
  ScreenplayAnalysisBeatRole,
  ScreenplayStoryLine,
  StoryLineLevel,
} from './model.js';

/**
 * The Story Arc as Core places it on the film. Every position is a percent
 * of the film (0–100), measured from the screenplay in standard layout.
 */
export interface StoryArcTimeline {
  /** About one minute per page; accurate only to within about 20%. */
  estimatedMinutes: number;
  storyLine: ScreenplayStoryLine & {
    /** null when that Cast Member was removed after the analysis. */
    castMemberName: string | null;
  };
  /** The current screenplay's Scenes, in order. */
  scenes: StoryArcTimelineScene[];
  acts: StoryArcTimelineAct[];
  /** All nine beats, in story order. */
  beats: StoryArcTimelineBeat[];
  questions: StoryArcTimelineQuestion[];
  openQuestionCounts: StoryArcOpenQuestionCount[];
  peakOpenQuestionCount: number;
  /** In display order. */
  notes: StoryArcNote[];
}

export interface StoryArcSpan {
  startPercent: number;
  endPercent: number;
}

export interface StoryArcTimelineScene {
  sceneId: string;
  startPercent: number;
  widthPercent: number;
  /** Whether something changes in the Scene; null when the Scene was added after the analysis. */
  turns: boolean | null;
  /** The story line's level after the Scene, held through Scenes without an analysis. */
  storyLineLevel: StoryLineLevel;
}

export interface StoryArcTimelineAct extends StoryArcSpan {
  role: ScreenplayAnalysisActRole;
  title: string;
}

export interface StoryArcBeatRange extends StoryArcSpan {
  /** Where the usual range comes from, in plain words. */
  source: string;
}

export interface StoryArcTimelineBeat {
  key: ScreenplayAnalysisBeatRole;
  label: string;
  /** null when no Scene was chosen, or its Scene was removed. */
  sceneId: string | null;
  positionPercent: number | null;
  usualRange: StoryArcBeatRange;
  /** 0 inside the usual range (within one point); negative when early. */
  offsetMinutes: number;
}

export interface StoryArcTimelineQuestion extends StoryArcSpan {
  key: string;
  /** Raised at the start of its raising Scene; open until the end of its answering Scene, or the end of the film. */
  answered: boolean;
}

export interface StoryArcOpenQuestionCount extends StoryArcSpan {
  count: number;
}

export type StoryArcNoteTone = 'worthALook' | 'passes' | 'forInformation';

interface StoryArcNoteBase<TKind extends string> {
  kind: TKind;
  tone: StoryArcNoteTone;
  /** Where the note sits on the chart, when it has a place. */
  span?: StoryArcSpan;
}

export interface ActProportionsNote extends StoryArcNoteBase<'actProportions'> {
  shares: [number, number, number];
  middleAct: StoryArcSpan;
}

export interface BeatOutsideRangeNote extends StoryArcNoteBase<'beatOutsideRange'> {
  beat: ScreenplayAnalysisBeatRole;
  positionPercent: number;
  usualRange: StoryArcBeatRange;
  offsetMinutes: number;
}

export interface BeatsSlightlyOutsideNote extends StoryArcNoteBase<'beatsSlightlyOutside'> {
  beats: Array<{ beat: ScreenplayAnalysisBeatRole; offsetMinutes: number }>;
}

export type BeatsAllInRangeNote = StoryArcNoteBase<'beatsAllInRange'>;

export interface StoryLineHoldNote extends StoryArcNoteBase<'storyLineHold'>, StoryArcSpan {
  minutes: number;
  /** The Scenes inside the stretch, when there are any. */
  firstSceneId?: string;
  lastSceneId?: string;
}

export interface StoryLineReachesWorstNote extends StoryArcNoteBase<'storyLineReachesWorst'> {
  sceneId: string;
  positionPercent: number;
}

export interface StoryLineNeverReachesWorstNote extends StoryArcNoteBase<'storyLineNeverReachesWorst'> {
  lowestLevel: StoryLineLevel;
}

export interface QuestionNeverAnsweredNote extends StoryArcNoteBase<'questionNeverAnswered'> {
  questionKey: string;
  raisedPercent: number;
}

export interface MainQuestionAnsweredNote extends StoryArcNoteBase<'mainQuestionAnswered'> {
  questionKey: string;
  sceneId: string;
  positionPercent: number;
  climaxSceneId: string | null;
}

export interface QuestionSilenceNote extends StoryArcNoteBase<'questionSilence'>, StoryArcSpan {
  minutes: number;
}

export interface ScenesWithoutChangeNote extends StoryArcNoteBase<'scenesWithoutChange'>, StoryArcSpan {
  firstSceneId: string;
  lastSceneId: string;
  minutes: number;
}

export interface QuestionsNeedReanalysisNote extends StoryArcNoteBase<'questionsNeedReanalysis'> {
  questionKeys: string[];
}

export type StoryArcNote =
  | ActProportionsNote
  | BeatOutsideRangeNote
  | BeatsSlightlyOutsideNote
  | BeatsAllInRangeNote
  | StoryLineHoldNote
  | StoryLineReachesWorstNote
  | StoryLineNeverReachesWorstNote
  | QuestionNeverAnsweredNote
  | MainQuestionAnsweredNote
  | QuestionSilenceNote
  | ScenesWithoutChangeNote
  | QuestionsNeedReanalysisNote;
