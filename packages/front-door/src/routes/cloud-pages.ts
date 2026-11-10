import { escapeHtml, renderPage } from '../pages/page-shell.js';
import type { SandboxProblem, WakeReport } from '../sandbox-object/renku-sandbox.js';
import { requireBrowserAccount } from './sign-in.js';

/** Shown while the sandbox restores and starts; refreshes into Studio once it is ready. */
export function wakingPage(): Response {
  return renderPage({
    title: 'Waking Renku',
    status: 503,
    refreshSeconds: 2,
    headers: { 'Retry-After': '2' },
    body: '<h1>Waking your Renku sandbox…</h1><p>Your projects are being restored. Studio opens on its own when it is ready.</p>',
  });
}

/** Why the sandbox cannot be woken right now: paused, over today\'s hours, or failed to start. */
export function sandboxProblemPage(report: WakeReport & { problem: SandboxProblem }): Response {
  const retry = report.phase === 'failed' ? '<p><a href="/cloud/waking?retry=1">Try again</a> · <a href="/cloud/history">Go back to an earlier save</a></p>' : '';
  return renderPage({
    title: 'Renku Cloud',
    status: 503,
    body: `<h1>Renku Cloud</h1><p>${escapeHtml(report.problem.message)}</p>${report.problem.suggestion ? `<p>${escapeHtml(report.problem.suggestion)}</p>` : ''}${retry}`,
  });
}

/** GET /cloud/waking: starts waking (optionally clearing a failed start) and sends the browser to Studio. */
export async function serveWaking(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const retry = new URL(request.url).searchParams.get('retry') === '1';
  const report = await env.RENKU_SANDBOX.getByName(account.accountId).beginWake({ retry });
  if (report.problem) {
    return sandboxProblemPage({ ...report, problem: report.problem });
  }
  return report.phase === 'ready' ? new Response(null, { status: 302, headers: { Location: '/' } }) : wakingPage();
}

/** GET /cloud/status: sandbox state and saving health for Studio's cloud banner. Never wakes the sandbox. */
export async function serveCloudStatus(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  return Response.json(await env.RENKU_SANDBOX.getByName(account.accountId).status(), { headers: { 'Cache-Control': 'no-store' } });
}
