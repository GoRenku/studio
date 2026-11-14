import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { AccountObject } from '../account-object/account-object.js';
import type { ProjectHistory } from '../account-object/project-history.js';
import { errorResponse } from '../http/error-response.js';
import { accountObjectOf } from '../objects/object-stubs.js';
import { escapeHtml, renderPage } from '../pages/page-shell.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireBrowserAccount } from './sign-in.js';

/** The page's script: the time picked in the person's own time zone becomes the instant the form sends. */
const PICK_TIME_SCRIPT = `<script>
for (const form of document.querySelectorAll('form[data-rewind]')) {
  const picker = form.querySelector('input[type=datetime-local]');
  const local = (ms) => { const date = new Date(Number(ms)); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); };
  picker.min = local(form.dataset.earliest);
  picker.max = local(Date.now());
  form.addEventListener('submit', () => { form.elements.restoreToMs.value = String(new Date(picker.value).getTime()); });
}
</script>`;

function formatTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function lastRewindText(history: ProjectHistory): string {
  const last = history.lastRewind;
  if (!last) return '';
  const state = last.undoneAtMs !== null ? `undone at ${formatTime(last.undoneAtMs)}` : 'current';
  return `<p>Last rewind: back to ${escapeHtml(formatTime(last.restoredToMs))}, at ${escapeHtml(formatTime(last.restoredAtMs))} (${state}${last.finished ? '' : ', finishing'}).</p>`;
}

function renderProject(history: ProjectHistory): string {
  const name = escapeHtml(history.projectName);
  const projectField = `<input type="hidden" name="project" value="${name}">`;
  const undo = history.lastRewind && history.lastRewind.undoneAtMs === null
    ? ` <form method="post" action="/cloud/history/undo">${projectField}<button class="action" type="submit">Undo the last rewind</button></form>`
    : '';
  const title = history.title === history.projectName ? '' : `<p>${escapeHtml(history.title)}</p>`;
  return `<h2>${name}</h2>${title}${lastRewindText(history)}
<div class="actions"><form method="post" action="/cloud/history/rewind" data-rewind data-earliest="${history.earliestMs}">${projectField}<input type="hidden" name="restoreToMs"><input type="datetime-local" name="localTime" required aria-label="Time to rewind ${name} to"> <button class="action" type="submit">Rewind to this time</button></form>${undo}</div>`;
}

/** GET /cloud/history: every Project, to rewind to a time in the last 30 days, and to undo its last rewind. */
export async function serveHistory(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) return account;
  const histories = await unwrapRpc(accountObjectOf(env, account.accountId).historyOverview());
  const query = new URL(request.url).searchParams;
  const done = query.get('rewound') ?? query.get('undone');
  const notice = done ? `<p class="notice"><strong>Done.</strong> ${escapeHtml(done)} ${query.has('rewound') ? 'is back at the time you chose' : 'is back as it was before its rewind'}. <a href="/">Open Studio</a></p>` : '';
  return renderPage({
    title: 'History',
    body: `<h1>History</h1>
<p>Renku Cloud keeps 30 days of each Project's history. Rewinding takes its database and files back to a time you choose; your settings and your other Projects stay as they are, and uploads still on their way are dropped. You can undo the last rewind.</p>
${notice}
${histories.length === 0 ? '<p>No Projects yet.</p>' : histories.map(renderProject).join('')}
<p><a href="/cloud/downloads">Project downloads</a> · <a href="/">Back to Studio</a></p>
${PICK_TIME_SCRIPT}`,
  });
}

type HistoryAction = (account: DurableObjectStub<AccountObject>, form: FormData) => Promise<{ query: string; projectName: string }>;

async function runHistoryAction(request: Request, env: Env, action: HistoryAction): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) return account;
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({ code: 'FRONT_DOOR_ORIGIN_REJECTED', message: 'A rewind must come from the history page.' }));
  }
  try {
    const { query, projectName } = await action(accountObjectOf(env, account.accountId), await request.formData());
    return new Response(null, { status: 303, headers: { Location: `/cloud/history?${query}=${encodeURIComponent(projectName)}` } });
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    return renderPage({
      title: 'History',
      status: error.code === 'CLOUD_HISTORY_REWIND_FAILED' ? 503 : 400,
      body: `<h1>Not rewound</h1><p>${escapeHtml(error.message)}</p>${error.suggestion ? `<p>${escapeHtml(error.suggestion)}</p>` : ''}<p><a href="/cloud/history">Back to history</a></p>`,
    });
  }
}

/** POST /cloud/history/rewind `{project, restoreToMs}`: rewinds the Project, then shows the history again. */
export async function rewindFromHistory(request: Request, env: Env): Promise<Response> {
  return await runHistoryAction(request, env, async (account, form) => {
    const projectName = String(form.get('project') ?? '');
    await unwrapRpc(account.rewindProject(projectName, Number(form.get('restoreToMs') || Number.NaN)));
    return { query: 'rewound', projectName };
  });
}

/** POST /cloud/history/undo `{project}`: undoes the Project's last rewind. */
export async function undoFromHistory(request: Request, env: Env): Promise<Response> {
  return await runHistoryAction(request, env, async (account, form) => {
    const projectName = String(form.get('project') ?? '');
    await unwrapRpc(account.undoProjectRewind(projectName));
    return { query: 'undone', projectName };
  });
}
