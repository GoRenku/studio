import { runWithCoreHost } from '@gorenku/studio-core/server';
import type { ProjectRuntime } from './project-runtime.js';

function changesProject(request: Request): boolean {
  return request.method !== 'GET' && request.method !== 'HEAD';
}

/**
 * Studio's Project routes in the Project's own object. After a change that
 * succeeded, the account's library summary of the Project is brought up to
 * date before the answer goes back, so the library shows the change at once.
 */
export async function serveProjectRequest(runtime: ProjectRuntime, request: Request): Promise<Response> {
  const app = await runtime.studioApp();
  const response = await runWithCoreHost(runtime.coreHost, () => app.fetch(request));
  if (changesProject(request) && response.ok) await runtime.librarySummary.reportIfChanged();
  return response;
}

/**
 * The answer of an object no Project was created in, or whose Project was
 * deleted: the front door named it from an outdated lookup and asks again.
 */
export function projectObjectWithoutProject(): Response {
  return new Response(null, { status: 421 });
}
