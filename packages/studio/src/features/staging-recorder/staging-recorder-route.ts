import { STAGING_RECORDER_PATH_PREFIX } from '@gorenku/studio-core/client';

/** Reads `/record/staging/:project/:shotPlan`; any other path is the Studio app. */
export function readStagingRecorderRoute(pathname: string): { projectName: string; shotPlanId: string } | null {
  if (!pathname.startsWith(STAGING_RECORDER_PATH_PREFIX)) return null;
  const [projectName, shotPlanId, ...rest] = pathname.slice(STAGING_RECORDER_PATH_PREFIX.length).split('/');
  if (!projectName || !shotPlanId || rest.length > 0) return null;
  return { projectName: decodeURIComponent(projectName), shotPlanId: decodeURIComponent(shotPlanId) };
}
