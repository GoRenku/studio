import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { sandboxProblemPage, wakingPage } from './cloud-pages.js';
import { requireBrowserAccount } from './sign-in.js';

/**
 * Signed-in browser traffic to Studio. Opening a page wakes the sandbox;
 * Studio's own requests reach it only while it is awake. The front door
 * enforces same-origin here, then drops Origin and Cookie: inside the sandbox
 * Studio sees an internal address, and the session cookie is the front door's.
 */
export async function routeBrowserRequest(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({
      code: 'FRONT_DOOR_ORIGIN_REJECTED',
      message: 'Studio requests must come from the Renku Studio page itself.',
    }));
  }
  const sandbox = env.RENKU_SANDBOX.getByName(account.accountId);
  if (isPageLoad(request)) {
    const report = await sandbox.beginWake();
    if (report.problem) {
      return sandboxProblemPage({ ...report, problem: report.problem });
    }
    if (report.phase !== 'ready') {
      return wakingPage();
    }
  }
  const forwarded = new Request(request);
  forwarded.headers.delete('Origin');
  forwarded.headers.delete('Cookie');
  return await sandbox.forward('studio', forwarded, isPageLoad(request) ? 'wake' : 'only-if-awake');
}

function isPageLoad(request: Request): boolean {
  return request.method === 'GET' && request.headers.get('Sec-Fetch-Mode') === 'navigate';
}
