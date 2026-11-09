import { useCallback, useEffect, useRef, useState } from 'react';
import { useStudioResourceRefresh } from '@/hooks/use-studio-resource-refresh';
import { readStudioShotPlanPrevis } from '@/services/shot-plan-previs/api';
import type { StudioShotPlanPrevis } from '@/services/shot-plan-previs/contracts';
import type { StudioSelectionHistory } from '../../movie-studio-selection';

/** Shows a Previs revision and video in the Studio route; no coverage video means the edit. */
export type PrevisRouteChange = (route: { previsRevisionId: string; previsCoverageVideoId?: string }, history: StudioSelectionHistory) => void;

/** Reads the plan's Previs and shows the revision the route names, or the latest when it names none. */
export function usePrevis(projectName: string, sceneId: string, shotPlanId: string, routeRevisionId: string | undefined, onRoute: PrevisRouteChange) {
  const [resource, setResource] = useState<StudioShotPlanPrevis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void readStudioShotPlanPrevis({ projectName, shotPlanId, signal: controller.signal }).then((next) => {
      if (controller.signal.aborted) return;
      setResource(next);
      setError(null);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load Previs.');
    });
    return () => controller.abort();
  }, [projectName, shotPlanId, refresh]);
  useFollowLatestRevision(resource, routeRevisionId, onRoute);
  useStudioResourceRefresh({
    projectName,
    matches: (keys) => keys.includes(`surface:scene:${sceneId}:shot-plans`)
      || keys.some((key) => resource?.resourceKeys.includes(key))
      || keys.includes(`surface:scene:${sceneId}:video-generations`)
      || keys.includes(`surface:shotPlan:${shotPlanId}:dialogue-audio`),
    onRefresh: reload,
  });
  const latestRevisionId = resource?.revisions.at(-1)?.id;
  const revisionId = routeRevisionId ?? latestRevisionId;
  const revision = resource?.revisions.find((entry) => entry.id === revisionId) ?? null;
  const unavailable = Boolean(resource && routeRevisionId && !revision);
  const showRevision = (id: string) => onRoute({ previsRevisionId: id }, 'push');
  const showVideo = (coverageVideoId: string | null) => {
    if (revision) onRoute({ previsRevisionId: revision.id, ...(coverageVideoId ? { previsCoverageVideoId: coverageVideoId } : {}) }, 'push');
  };
  const showLatest = latestRevisionId ? () => onRoute({ previsRevisionId: latestRevisionId }, 'replace') : null;
  return { resource, error, reload, revision, unavailable, showRevision, showVideo, showLatest, projectName, shotPlanId };
}

/**
 * Writes the latest revision into the route when it names none, and moves a
 * viewer who was on the latest revision to a newly recorded one.
 */
function useFollowLatestRevision(resource: StudioShotPlanPrevis | null, routeRevisionId: string | undefined, onRoute: PrevisRouteChange) {
  const handled = useRef<StudioShotPlanPrevis | null>(null);
  const change = useRef(onRoute);
  useEffect(() => { change.current = onRoute; }, [onRoute]);
  useEffect(() => {
    const latest = resource?.revisions.at(-1)?.id;
    if (!resource || !latest) return;
    const previousLatest = handled.current !== resource ? handled.current?.revisions.at(-1)?.id : undefined;
    handled.current = resource;
    if (!routeRevisionId || (routeRevisionId === previousLatest && previousLatest !== latest)) {
      change.current({ previsRevisionId: latest }, 'replace');
    }
  }, [resource, routeRevisionId]);
}
