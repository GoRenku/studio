import { useCallback, useEffect, useState } from 'react';
import type { StagingSelection } from '../staging-selection';

export type TimelineGroupKey = 'cameras' | 'dialogue' | 'cast';

type OpenGroups = Record<TimelineGroupKey, boolean>;

const STORAGE_KEY = 'renku-studio.staging-timeline.groups';
const ALL_OPEN: OpenGroups = { cameras: true, dialogue: true, cast: true };

/** The group a selection lives in; selecting it opens that group. */
const GROUP_OF_SELECTION: Partial<Record<StagingSelection['kind'], TimelineGroupKey>> = { camera: 'cameras', figure: 'cast', object: 'cast' };

/**
 * Which timeline groups are open. Remembered in this browser only; the tab
 * works the same when storage is unavailable.
 */
export function useTimelineGroups(selection: StagingSelection | null) {
  const [open, setOpen] = useState<OpenGroups>(readStoredGroups);
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
    } catch {
      // Storage is a convenience; the groups still fold for this visit.
    }
  }, [open]);
  // A new selection opens its group, adjusted while rendering rather than in an effect.
  const selectionKey = selection ? `${selection.kind}:${selection.key}` : null;
  const [seenSelection, setSeenSelection] = useState(selectionKey);
  if (selectionKey !== seenSelection) {
    setSeenSelection(selectionKey);
    const group = selection ? GROUP_OF_SELECTION[selection.kind] : undefined;
    if (group && !open[group]) setOpen({ ...open, [group]: true });
  }
  const toggle = useCallback((key: TimelineGroupKey) => setOpen((current) => ({ ...current, [key]: !current[key] })), []);
  return { open, toggle };
}

function readStoredGroups(): OpenGroups {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<OpenGroups> | null;
    return {
      cameras: stored?.cameras !== false,
      dialogue: stored?.dialogue !== false,
      cast: stored?.cast !== false,
    };
  } catch {
    return ALL_OPEN;
  }
}
