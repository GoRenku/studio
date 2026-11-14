import type { RenkuAccount } from '../accounts/accounts.js';
import { projectNotInLibrary } from '../database/database-host-errors.js';
import { deliverStoredObject } from '../files/stored-object-delivery.js';
import { errorResponse } from '../http/error-response.js';
import { projectNameInBody } from '../http/project-name-in-body.js';
import { accountObjectOf, projectObjectOf } from '../objects/object-stubs.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { ProjectDirectory } from './project-directory.js';
import { projectChangedDuringRequest } from './studio-api-errors.js';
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

/** The request as an object receives it: the browser's session cookie belongs to the front door. */
function forwardedRequest(request: Request, body?: string): Request {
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
  focusedProject: async (input) => {
    const projectName = await unwrapRpc(accountObjectOf(input.env, input.account.accountId).focusedProjectName());
    return projectName === null ? await forwardToAccount(input) : await forwardToProject(input, projectName);
  },
};

function forward<Kind extends StudioApiTarget['kind']>(input: StudioApiRequest, target: Extract<StudioApiTarget, { kind: Kind }>): Promise<Response> {
  return (FORWARDERS[target.kind] as Forwarders[Kind])(input, target);
}

/** Sends a signed-in Studio API request to the object the route table names, and delivers any stored object it answers with. */
export async function forwardStudioApiRequest(input: StudioApiRequest): Promise<Response> {
  return await forward(input, studioApiTarget(input.request.method, new URL(input.request.url).pathname));
}
