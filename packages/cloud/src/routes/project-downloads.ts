import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { projectNotInLibrary } from '../database/database-host-errors.js';
import { folderArchiveSize, folderArchiveStream, type FolderArchiveMember } from '../files/folder-archive.js';
import { withKnownLength } from '../files/sha256-stream.js';
import { errorResponse } from '../http/error-response.js';
import { accountObjectOf, projectObjectOf } from '../objects/object-stubs.js';
import { escapeHtml, renderPage } from '../pages/page-shell.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireBrowserAccount } from './sign-in.js';

interface DownloadableProject {
  projectName: string;
  title: string;
  folders: string[];
}

function fileNameOf(name: string): string {
  return name.replace(/["\\\r\n/]/g, '-');
}

/** GET /cloud/downloads: every Project of the account, to download whole or one folder at a time. */
export async function serveProjectDownloads(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) return account;
  const registrations = await unwrapRpc(accountObjectOf(env, account.accountId).projectRegistrations());
  const projects: DownloadableProject[] = [];
  for (const registration of registrations) {
    const folders = await unwrapRpc(projectObjectOf(env, { accountId: account.accountId, projectId: registration.projectId }).archiveFolders());
    projects.push({ projectName: registration.projectName, title: registration.title, folders });
  }
  return renderPage({
    title: 'Downloads',
    body: `<h1>Project downloads</h1>
<p>Download a Project's files, or one of its folders, as one .tar archive. To take a whole Project with its database to your computer, run <code>renku cloud download --project &lt;name&gt;</code> there.</p>
${projects.length === 0 ? '<p>No Projects yet.</p>' : projects.map(renderProject).join('')}
<p><a href="/cloud/history">History</a> · <a href="/">Back to Studio</a></p>`,
  });
}

/**
 * POST /cloud/downloads/archive `{project, folder?}` from the downloads page:
 * the Project's files, or one folder's, as a `.tar` streamed here from the
 * file index and R2, with its length known before the first byte.
 */
export async function serveProjectArchive(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) return account;
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({ code: 'FRONT_DOOR_ORIGIN_REJECTED', message: 'A Project download must come from the downloads page.' }));
  }
  const form = await request.formData();
  const projectName = String(form.get('project') ?? '');
  const folder = String(form.get('folder') ?? '');
  let members: FolderArchiveMember[];
  try {
    const registered = await unwrapRpc(accountObjectOf(env, account.accountId).resolveProject(projectName));
    if (!registered) throw projectNotInLibrary(projectName);
    const project = projectObjectOf(env, { accountId: account.accountId, projectId: registered.projectId });
    members = await unwrapRpc(folder ? project.folderArchiveMembers(folder) : project.projectArchiveMembers()) as FolderArchiveMember[];
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    return renderPage({
      title: 'Downloads',
      status: 404,
      body: `<h1>Not downloaded</h1><p>${escapeHtml(error.message)}</p><p><a href="/cloud/downloads">Back to downloads</a></p>`,
    });
  }
  const archiveName = `${fileNameOf(folder ? folder.split('/').at(-1)! : projectName)}.tar`;
  const size = folderArchiveSize(members);
  return new Response(withKnownLength(folderArchiveStream(env.RENKU_BUCKET, members), size), {
    headers: {
      'Content-Type': 'application/x-tar',
      'Content-Disposition': `attachment; filename="${archiveName}"`,
      'Content-Length': String(size),
      'Cache-Control': 'no-store',
    },
  });
}

/** The folders directly in `parent` ('' for the Project's top level), by their parent, from the Project's folder paths. */
function foldersByParent(folders: readonly string[]): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const folder of [...folders].sort()) {
    const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
    children.set(parent, [...(children.get(parent) ?? []), folder]);
  }
  return children;
}

/**
 * The folders in `parent`, each one to choose: a folder that holds folders
 * opens to show them, so the top-level folders come first however deep the
 * Project goes.
 */
function renderFolderList(children: ReadonlyMap<string, string[]>, parent: string): string {
  const items = (children.get(parent) ?? []).map((folder) => {
    const name = escapeHtml(folder.slice(folder.lastIndexOf('/') + 1));
    const choice = `<input type="radio" name="folder" value="${escapeHtml(folder)}" aria-label="${escapeHtml(folder)}" required>`;
    return children.has(folder)
      ? `<li><details><summary>${choice} ${name}</summary>${renderFolderList(children, folder)}</details></li>`
      : `<li><label>${choice} ${name}</label></li>`;
  });
  return `<ul class="folders">${items.join('')}</ul>`;
}

function renderProject(project: DownloadableProject): string {
  const name = escapeHtml(project.projectName);
  const projectField = `<input type="hidden" name="project" value="${name}">`;
  const folderForm = project.folders.length === 0
    ? ''
    : `<form class="folder-choice" method="post" action="/cloud/downloads/archive" aria-label="Folders of ${name}">${projectField}${renderFolderList(foldersByParent(project.folders), '')}<button class="action" type="submit">Download folder</button></form>`;
  const title = project.title === project.projectName ? '' : `<p>${escapeHtml(project.title)}</p>`;
  return `<h2>${name}</h2>${title}
<div class="actions"><form method="post" action="/cloud/downloads/archive">${projectField}<button class="action" type="submit">Download project</button></form></div>${folderForm}`;
}
