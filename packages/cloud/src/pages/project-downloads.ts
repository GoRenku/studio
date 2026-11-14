import { StructuredError } from '@gorenku/studio-diagnostics';
import { asStructuredError, errorResponse } from '../http/error-response.js';
import { requireBrowserAccount } from '../routes/sign-in.js';
import { listSavedProjectFolders, type SavedProjectFolders } from '../storage/saved-project-folders.js';
import { escapeHtml, renderPage } from './page-shell.js';

/** The sandbox control route that packs a project or folder and links the archive. */
const PROJECT_ARCHIVES_URL = 'http://sandbox/project-archives';

/** GET /cloud/downloads: every saved project, to download whole or one folder at a time. */
export async function serveProjectDownloads(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const projects = await listSavedProjectFolders(env, { accountId: account.accountId });
  return renderPage({
    title: 'Downloads',
    body: `<h1>Project downloads</h1>
<p>Download a project, or one of its folders, as one .tar archive. Renku wakes your sandbox to make it, which takes a while for a large project.</p>
${projects.length === 0 ? '<p>No saved projects yet.</p>' : projects.map(renderProject).join('')}
<p><a href="/cloud/history">Saved versions</a> · <a href="/">Back to Studio</a></p>`,
  });
}

/** POST /cloud/downloads/archive `{project, folder?}`: wakes the sandbox, has it pack the archive and sends the browser to its link. */
export async function requestProjectArchive(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({ code: 'FRONT_DOOR_ORIGIN_REJECTED', message: 'A project download must come from the downloads page.' }));
  }
  const form = await request.formData();
  const projectName = String(form.get('project') ?? '');
  const folder = String(form.get('folder') ?? '');
  const archiveRequest = new Request(PROJECT_ARCHIVES_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(folder ? { projectName, folder } : { projectName }),
  });
  let response: Response;
  try {
    response = await env.RENKU_SANDBOX.getByName(account.accountId).forward('control', archiveRequest, 'wake');
  } catch (error) {
    // Waking can be refused: the cloud is paused, or today's awake hours are used up.
    const refused = asStructuredError(error);
    if (refused) {
      return downloadProblemPage(refused.message, 503);
    }
    throw error;
  }
  const answer = (await response.json().catch(() => null)) as { archiveUrl?: unknown; error?: { message?: unknown } } | null;
  if (!response.ok || typeof answer?.archiveUrl !== 'string') {
    const message = typeof answer?.error?.message === 'string' ? answer.error.message : 'The archive could not be made.';
    return downloadProblemPage(message, response.ok ? 502 : response.status);
  }
  return new Response(null, { status: 303, headers: { Location: answer.archiveUrl } });
}

function renderProject(project: SavedProjectFolders): string {
  const name = escapeHtml(project.projectFolder);
  const projectField = `<input type="hidden" name="project" value="${name}">`;
  const folderForm = project.folders.length === 0
    ? ''
    : ` <form method="post" action="/cloud/downloads/archive">${projectField}<select name="folder" aria-label="Folder of ${name}">${project.folders.map((folder) => `<option value="${escapeHtml(folder)}">${escapeHtml(folder)}</option>`).join('')}</select> <button class="action" type="submit">Download folder</button></form>`;
  return `<h2>${name}</h2>
<div class="actions"><form method="post" action="/cloud/downloads/archive">${projectField}<button class="action" type="submit">Download project</button></form>${folderForm}</div>`;
}

function downloadProblemPage(message: string, status: number): Response {
  return renderPage({
    title: 'Downloads',
    status,
    body: `<h1>Not downloaded</h1><p>${escapeHtml(message)}</p><p><a href="/cloud/downloads">Back to downloads</a></p>`,
  });
}
