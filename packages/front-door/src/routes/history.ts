import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { escapeHtml, renderPage } from '../pages/page-shell.js';
import { listProjectSaves, goBackToSave, type ProjectHistory } from '../storage/history.js';
import { requireBrowserAccount } from './sign-in.js';

/** GET /cloud/history: every project's kept saves, newest first, with a way back to each. */
export async function serveHistory(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const projects = await listProjectSaves(env, { accountId: account.accountId });
  const restored = new URL(request.url).searchParams.get('restored');
  return renderPage({
    title: 'History',
    body: `<h1>Saved versions</h1>
<p>Renku Cloud saves your projects every few minutes. Going back makes an earlier save the current one; the newer saves stay here, so you can go forward again.</p>
${restored ? `<p><strong>Done.</strong> Studio opens from save ${escapeHtml(restored)}. <a href="/">Open Studio</a></p>` : ''}
${projects.length === 0 ? '<p>No saves yet.</p>' : projects.map(renderProject).join('')}
<p><a href="/cloud/downloads">Project downloads</a> · <a href="/">Back to Studio</a></p>`,
  });
}

/** POST /cloud/history/restore: puts the sandbox to sleep after a final save, then makes the chosen save current. */
export async function restoreFromHistory(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({ code: 'FRONT_DOOR_ORIGIN_REJECTED', message: 'Going back to a save must come from the history page.' }));
  }
  const form = await request.formData();
  const projectId = String(form.get('projectId') ?? '');
  const saveId = String(form.get('saveId') ?? '');
  const slept = await env.RENKU_SANDBOX.getByName(account.accountId).sleepNow();
  if (!slept) {
    return renderPage({
      title: 'History',
      status: 409,
      body: '<h1>Not yet</h1><p>Your sandbox has changes it cannot save right now, so going back would lose them. Try again in a few minutes.</p><p><a href="/cloud/history">Back to history</a></p>',
    });
  }
  await goBackToSave(env, { accountId: account.accountId }, projectId, saveId);
  return new Response(null, { status: 303, headers: { Location: `/cloud/history?restored=${encodeURIComponent(saveId)}` } });
}

function renderProject(project: ProjectHistory): string {
  const rows = project.saves.map((save) => `<tr>
<td>${escapeHtml(formatSaveTime(save.createdAt))}</td>
<td>${save.fileCount} files · ${formatBytes(save.totalBytes)}</td>
<td>${save.saveId === project.latestSaveId ? 'Current' : `<form method="post" action="/cloud/history/restore"><input type="hidden" name="projectId" value="${escapeHtml(project.projectId)}"><input type="hidden" name="saveId" value="${escapeHtml(save.saveId)}"><button class="action" type="submit">Go back to this save</button></form>`}</td>
</tr>`).join('');
  return `<h2>${escapeHtml(project.projectFolder)}</h2><table><thead><tr><th>Saved</th><th>Contents</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function formatSaveTime(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
