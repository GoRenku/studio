import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { renderStagingStills, type StagingStills } from './staging-stills';

/**
 * Renders the stills once each time the dialog opens, from the staging as it
 * is then. Stills are decoration: when they cannot be rendered (no WebGL, an
 * image card that failed to load) the result stays null and the dialog shows
 * its placeholders.
 */
export function useStagingStills(resolved: StudioResolvedStaging, open: boolean): StagingStills | null {
  const [stills, setStills] = useState<StagingStills | null>(null);
  const latest = useRef(resolved);

  useLayoutEffect(() => {
    latest.current = resolved;
  });

  useEffect(() => {
    if (!open) return;
    let current = true;
    renderStagingStills(latest.current).then(
      (rendered) => { if (current) setStills(rendered); },
      () => {},
    );
    return () => {
      current = false;
      setStills(null);
    };
  }, [open]);

  return stills;
}
