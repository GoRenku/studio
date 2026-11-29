import type { RenkuAccount } from '../accounts/accounts.js';
import { projectNotInLibrary } from '../database/database-host-errors.js';
import { deliverStoredObject } from '../files/stored-object-delivery.js';
import { errorResponse } from '../http/error-response.js';
import { projectNameInBody } from '../http/project-name-in-body.js';
import { accountObjectOf, projectObjectOf } from '../objects/object-stubs.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { ProjectDirectory } from './project-directory.js';
import { focusMovedDuringRequest, projectChangedDuringRequest } from './studio-api-errors.js';
import { studioApiTarget, type StudioApiTarget } from './studio-api-routes.js';

/** A signed-in Studio API request, on its way to one of the account's objects. */
export interface StudioApiRequest {
  request: Request;
  env: Env;
  account: RenkuAccount;
}

type Forwarders = {
  [Kind in StudioApiTarget['kind']]: (input: StudioApiRequest, target: Extract<StudioApiTarget, { kind: Kind }>) => Promise<Response>;
};

const projectDirectory = new ProjectDirectory();

/** What a Project object answers when Core asks it for another Project's database. */
const PROJECT_OBJECT_MISMATCH = 'CLOUD_PROJECT_OBJECT_MISMATCH';

/** The request as an object receives it: the browser's session cookie belongs to the front door. */
export function forwardedRequest(request: Request, body?: string): Request {
  const headers = new Headers(request.headers);
  headers.delete('Cookie');
  return body === undefined ? new Request(request, { headers }) : new Request(request.url, { method: request.method, headers, body });
}

async function forwardToAccount(input: StudioApiRequest, body?: string): Promise<Response> {
  const response = await accountObjectOf(input.env, input.account.accountId).fetch(forwardedRequest(input.request, body));
  return await deliverStoredObject(input.env.RENKU_BUCKET, input.request, response);
}

/**
 * Sends the request to the Project's object, found through the directory.
 * An object that holds no Project (421) was found through an outdated entry:
 * the entry is forgotten and the name looked up again, and a request that
 * can be sent twice goes to the Project's current object.
 */
async function forwardToProject(input: StudioApiRequest, projectName: string, body?: string): Promise<Response> {
  const { env, account } = input;
  const key = { accountId: account.accountId, projectName };
  const resolve = async () => (await unwrapRpc(accountObjectOf(env, account.accountId).resolveProject(projectName)))?.projectId ?? null;
  const send = (projectId: string) => projectObjectOf(env, { accountId: account.accountId, projectId }).fetch(forwardedRequest(input.request, body));
  const projectId = await projectDirectory.projectId(key, resolve);
  if (projectId === null) return errorResponse(404, projectNotInLibrary(projectName));
  let response = await send(projectId);
  if (response.status === 421) {
    projectDirectory.forget(key);
    const current = await projectDirectory.projectId(key, resolve);
    if (current === null) return errorResponse(404, projectNotInLibrary(projectName));
    const repeatable = body !== undefined || input.request.method === 'GET' || input.request.method === 'HEAD';
    if (current === projectId || !repeatable) return errorResponse(409, projectChangedDuringRequest(projectName));
    response = await send(current);
  }
  return await deliverStoredObject(env.RENKU_BUCKET, input.request, response);
}

const FORWARDERS: Forwarders = {
  account: async (input) => await forwardToAccount(input),
  projectCreation: async (input) => await accountObjectOf(input.env, input.account.accountId).createProject(forwardedRequest(input.request)),
  projectDeletion: async (input, target) => {
    const response = await forwardToAccount(input);
    projectDirectory.forget({ accountId: input.account.accountId, projectName: target.projectName });
    return response;
  },
  project: async (input, target) => await forwardToProject(input, target.projectName),
  projectNamedInBody: async (input) => {
    const body = await input.request.text();
    const projectName = projectNameInBody(body);
    // Without a Project name, Studio's account route answers the request it cannot read.
    return projectName === null ? await forwardToAccount(input, body) : await forwardToProject(input, projectName, body);
  },
  focusedProject: async (input) => await forwardToFocusedProject(input),
};

/** The answer of a Project object that Core sent another Project's work, as when Studio's focus moved while the request was on its way. */
async function answeredForAnotherProject(response: Response): Promise<boolean> {
  if (response.status !== 500) return false;
  const answer = (await response.clone().json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return answer?.error?.code === PROJECT_OBJECT_MISMATCH;
}

/**
 * Sends the request to the object of the Project Studio's focus shows, or to
 * the AccountObject when no tab shows one. When the focus moves to another
 * Project between the AccountObject's read and the Project object's, the
 * object answers that it holds another Project; the focus is read again and
 * the request sent once more, and a focus that moves again answers 409.
 */
async function forwardToFocusedProject(input: StudioApiRequest): Promise<Response> {
  const account = accountObjectOf(input.env, input.account.accountId);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const projectName = await unwrapRpc(account.focusedProjectName());
    if (projectName === null) return await forwardToAccount(input);
    const response = await forwardToProject(input, projectName);
    if (!(await answeredForAnotherProject(response))) return response;
    await response.body?.cancel();
  }
  return errorResponse(409, focusMovedDuringRequest());
}

function forward<Kind extends StudioApiTarget['kind']>(input: StudioApiRequest, target: Extract<StudioApiTarget, { kind: Kind }>): Promise<Response> {
  return (FORWARDERS[target.kind] as Forwarders[Kind])(input, target);
}

/** Sends a signed-in Studio API request to the object the route table names, and delivers any stored object it answers with. */
export async function forwardStudioApiRequest(input: StudioApiRequest): Promise<Response> {
  return await forward(input, studioApiTarget(input.request.method, new URL(input.request.url).pathname));
}
