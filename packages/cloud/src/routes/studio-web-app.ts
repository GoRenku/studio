import { createStudioBootstrapScript } from '@gorenku/studio/server-runtime-token';
import { studioApiTokenFor } from '../studio/studio-api-token.js';
import { requireBrowserAccount } from './sign-in.js';

function isHtml(response: Response): boolean {
  return (response.headers.get('Content-Type') ?? '').startsWith('text/html');
}

/**
 * Studio's web app from the Worker's static assets, for signed-in visitors;
 * any other path is the single-page app's. The page carries the account's
 * Studio API token and the cloud edition, as the local Studio server writes
 * them into its page.
 */
export async function serveStudioWebApp(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const response = await env.ASSETS.fetch(request);
  if (!isHtml(response)) {
    return response;
  }
  const script = createStudioBootstrapScript(await studioApiTokenFor(env, account.accountId), 'cloud');
  const page = new HTMLRewriter().on('head', { element: (head) => void head.append(script, { html: true }) }).transform(response);
  const headers = new Headers(page.headers);
  // The page carries this account's token.
  headers.set('Cache-Control', 'no-store');
  return new Response(page.body, { status: page.status, headers });
}
