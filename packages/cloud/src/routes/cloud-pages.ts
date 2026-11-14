import { requireBrowserAccount } from './sign-in.js';

/**
 * GET /cloud/status: what Studio's cloud banner reads. Each change is stored
 * when it is made and nothing has to wake, so there is nothing to warn about.
 */
export async function serveCloudStatus(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  return Response.json({ phase: 'ready', lastSavedAt: null, saveFailing: null }, { headers: { 'Cache-Control': 'no-store' } });
}
