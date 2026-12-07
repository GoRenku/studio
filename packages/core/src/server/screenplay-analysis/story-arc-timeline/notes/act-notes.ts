import type { StoryArcNoteFinder } from './note-context.js';

/** Most films give the middle act about half their length. */
const MIDDLE_ACT_USUAL_SHARE = 50;
const MIDDLE_ACT_ALLOWANCE = 10;

export const actNotes: StoryArcNoteFinder = ({ acts }) => {
  if (acts.length !== 3) { return []; }
  const [first, middle, last] = acts as [typeof acts[0], typeof acts[0], typeof acts[0]];
  const share = (act: typeof first) => act.endPercent - act.startPercent;
  const middleAct = { startPercent: middle.startPercent, endPercent: middle.endPercent };
  return [{
    kind: 'actProportions',
    tone: Math.abs(share(middle) - MIDDLE_ACT_USUAL_SHARE) > MIDDLE_ACT_ALLOWANCE ? 'worthALook' : 'passes',
    span: middleAct,
    shares: [share(first), share(middle), share(last)],
    middleAct,
  }];
};
