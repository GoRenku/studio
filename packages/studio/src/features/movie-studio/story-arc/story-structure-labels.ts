import type {
  SceneValueCharge,
  ScreenplayAnalysisBeatRole,
  StoryLineLevel,
} from '@gorenku/studio-core/client';

/** Display names for story beats, shared by the Story Arc and Character Arc charts. */
export const DEFAULT_BEAT_LABELS: Record<ScreenplayAnalysisBeatRole, string> = {
  hook: 'Hook',
  incitingIncident: 'Inciting Incident',
  firstPlotPoint: 'First Turn',
  firstPinchPoint: 'First Pinch',
  midpoint: 'Midpoint',
  secondPinchPoint: 'Second Pinch',
  secondPlotPoint: 'Crisis',
  climax: 'Climax',
  resolution: 'Resolution',
};

/** Structural beats marked on the chart, in story order. */
export const PRIMARY_BEAT_KEYS: ScreenplayAnalysisBeatRole[] = [
  'hook',
  'incitingIncident',
  'firstPlotPoint',
  'midpoint',
  'secondPlotPoint',
  'climax',
  'resolution',
];

/** What each beat is, in plain words, for the Story Arc's beat details. */
export const BEAT_DESCRIPTIONS: Record<ScreenplayAnalysisBeatRole, string> = {
  hook: 'the opening that makes you want to keep watching.',
  incitingIncident: "the event that knocks the main character's life off balance and starts the story.",
  firstPlotPoint: 'the main character commits, and the main story begins. This ends the first act.',
  firstPinchPoint: 'a reminder of what the main character is up against.',
  midpoint: 'a big reversal halfway through that changes what the character is after.',
  secondPinchPoint: 'the opposition presses again, harder.',
  secondPlotPoint: 'the lowest moment, which launches the final act. This ends the middle act.',
  climax: "the final confrontation, where the story's main question is answered.",
  resolution: 'the aftermath and the new normal.',
};

/** Plain names for the four story line levels, best to worst. */
export const STORY_LINE_LEVEL_LABELS: Record<StoryLineLevel, string> = {
  good: 'Good',
  bad: 'Bad',
  worse: 'Worse',
  worst: 'Worst',
};

/** How a Scene's value at stake stands, in plain words. */
export const VALUE_CHARGE_LABELS: Record<SceneValueCharge, string> = {
  positive: 'good',
  negative: 'bad',
};
