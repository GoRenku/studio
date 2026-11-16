import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectTableRows, ProjectTransferEntry, ProjectTransferStart } from '@gorenku/studio-core/server';
import type { AccountObject } from '../account-object/account-object.js';
import { resolveAccount } from '../accounts/accounts.js';
import { verifyAgentToken } from '../accounts/agent-tokens.js';
import { MEMBERSHIP_REFUSAL_STATUS } from '../accounts/memberships.js';
import { projectNotInLibrary } from '../database/database-host-errors.js';
import { errorResponse } from '../http/error-response.js';
import { accountObjectOf, projectObjectOf } from '../objects/object-stubs.js';
import { mcpResource } from '../routes/oauth-metadata.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { projectTransferInvalid } from './transfer-errors.js';

const TRANSFERS_PATH = '/cloud/project-transfers';

/** A signed-in transfer request: the account, the Project its path names, and the request. */
interface TransferRequest {
  request: Request;
  env: Env;
  accountId: string;
  projectName: string;
}

type TransferStep = (input: TransferRequest) => Promise<unknown>;

/** How the front door answers each structured refusal of a transfer; any other is 400. */
const STATUS_FOR_CODE: Readonly<Record<string, number>> = {
  CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS: 409,
  CLOUD_PROJECT_TRANSFER_IN_PROGRESS: 409,
  CLOUD_PROJECT_TRANSFER_SCHEMA_MISMATCH: 409,
  CLOUD_PROJECT_TRANSFER_BLOBS_MISSING: 409,
  CLOUD_PROJECT_TRANSFER_NOT_FOUND: 404,
  PROJECT_DATA020: 404,
  ...MEMBERSHIP_REFUSAL_STATUS,
  FRONT_DOOR_SIGN_IN_REQUIRED: 401,
  FRONT_DOOR_TOKEN_INVALID: 401,
};

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw projectTransferInvalid('The request body is not a JSON object.');
  return body as Record<string, unknown>;
}

function account(input: TransferRequest): DurableObjectStub<AccountObject> {
  return accountObjectOf(input.env, input.accountId);
}

async function incomingProject(input: TransferRequest) {
  const projectId = await unwrapRpc(account(input).incomingProject(input.projectName));
  return projectObjectOf(input.env, { accountId: input.accountId, projectId });
}

async function libraryProject(input: TransferRequest) {
  const registered = await unwrapRpc(account(input).resolveProject(input.projectName));
  if (!registered) throw projectNotInLibrary(input.projectName);
  return projectObjectOf(input.env, { accountId: input.accountId, projectId: registered.projectId });
}

/** Each transfer step by method and the last segment of its path. The object that owns a step checks what its body holds. */
const TRANSFER_STEPS: Readonly<Record<string, TransferStep>> = {
  'POST start': async (input) => await unwrapRpc(account(input).startProjectTransfer(await jsonBody(input.request) as unknown as ProjectTransferStart)),
  'POST rows': async (input) => await unwrapRpc((await incomingProject(input)).stageTransferRows(await jsonBody(input.request) as unknown as ProjectTableRows)),
  'POST entries': async (input) => {
    const { entries } = await jsonBody(input.request);
    return await unwrapRpc((await incomingProject(input)).stageTransferEntries(entries as ProjectTransferEntry[]));
  },
  'POST finish': async (input) => await unwrapRpc(account(input).finishProjectTransfer(input.projectName)),
  'GET manifest': async (input) => await unwrapRpc((await libraryProject(input)).transferManifest()),
  'GET rows': async (input) => {
    const query = new URL(input.request.url).searchParams;
    return await unwrapRpc((await libraryProject(input)).transferRows(query.get('table') ?? '', Number(query.get('after') ?? '0')));
  },
};

/** The step a path names: the start, a Project's manifest, or one of its steps. */
function stepOf(pathname: string): { step: string; projectName: string } | null {
  if (pathname === TRANSFERS_PATH) return { step: 'start', projectName: '' };
  const [projectName, step, ...rest] = pathname.slice(TRANSFERS_PATH.length + 1).split('/');
  if (!projectName || rest.length > 0) return null;
  return { step: step ?? 'manifest', projectName: decodeURIComponent(projectName) };
}

/**
 * `/cloud/project-transfers/*`: moving a Project in from a computer
 * (`renku cloud upload`) and out to one (`renku cloud download`), for the
 * CLI signed in with `renku cloud sign-in`, whose token is the AI apps' own.
 * Each step is the account's or a Project object's; the front door only
 * signs the caller in and routes.
 */
export async function routeProjectTransferRequest(request: Request, env: Env): Promise<Response> {
  const target = stepOf(new URL(request.url).pathname);
  const step = target ? TRANSFER_STEPS[`${request.method} ${target.step}`] : undefined;
  if (!target || !step) return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
  try {
    const identity = await verifyAgentToken(env, request, mcpResource(request));
    const { accountId } = await resolveAccount(env, identity);
    return Response.json(await step({ request, env, accountId, projectName: target.projectName }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    return errorResponse(STATUS_FOR_CODE[error.code] ?? 400, error);
  }
}
