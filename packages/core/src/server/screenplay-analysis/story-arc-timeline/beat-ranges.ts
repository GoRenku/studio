import type { ScreenplayAnalysisBeatRole } from '../../../client/screenplay-analysis/model.js';
import type { StoryArcBeatRange } from '../../../client/screenplay-analysis/story-arc-timeline.js';

/** A beat within this many points of its usual range counts as inside it. */
export const BEAT_RANGE_TOLERANCE_PERCENT = 1;

/**
 * Where each beat usually falls, as a percent of the film, in story order.
 * The ranges come from Syd Field and Save the Cat, widened by 2.5 points
 * either side where the source gives a single point.
 */
export const STORY_BEAT_RANGES: Record<ScreenplayAnalysisBeatRole, StoryArcBeatRange> = {
  hook: {
    startPercent: 0,
    endPercent: 10,
    source: 'Save the Cat: the setup is the first 10% of the script.',
  },
  incitingIncident: {
    startPercent: 7,
    endPercent: 14,
    source: "Save the Cat's Catalyst: 10%, or page 12 of 110 (11%), plus 2.5% either side.",
  },
  firstPlotPoint: {
    startPercent: 14,
    endPercent: 28,
    source: "Syd Field's Plot Point I: pages 20–30 of 120 (17–25%). Save the Cat's Break into Two: 20%, or page 25 of 110 (23%). Plus 2.5% either side.",
  },
  firstPinchPoint: {
    startPercent: 35,
    endPercent: 40,
    source: "Summaries of Syd Field put Pinch I about 3/8 of the way in (37.5%), plus 2.5% either side. Not found in Field's own text.",
  },
  midpoint: {
    startPercent: 47,
    endPercent: 53,
    source: 'Save the Cat: 50%. Syd Field: about page 60 of 120 (50%). Plus 2.5% either side.',
  },
  secondPinchPoint: {
    startPercent: 60,
    endPercent: 65,
    source: "Summaries of Syd Field put Pinch II about 5/8 of the way in (62.5%), plus 2.5% either side. Not found in Field's own text.",
  },
  secondPlotPoint: {
    startPercent: 64,
    endPercent: 83,
    source: "Syd Field's Plot Point II: pages 80–90 of 120 (67–75%). Save the Cat's Break into Three: 80%, or page 85 of 110 (77%). Plus 2.5% either side.",
  },
  climax: {
    startPercent: 77,
    endPercent: 99,
    source: "Save the Cat's Finale: 80–99%, or pages 85–110 of 110 (77–100%).",
  },
  resolution: {
    startPercent: 97,
    endPercent: 100,
    source: "Save the Cat's Final Image: the last page, plus 2.5% before it.",
  },
};

export const STORY_BEAT_ORDER = Object.keys(STORY_BEAT_RANGES) as ScreenplayAnalysisBeatRole[];
