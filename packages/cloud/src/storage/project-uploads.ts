import { readAccountProjects } from './account-files.js';
import type { AccountScope } from './bucket-layout.js';
import { readRecordSaveBody, recordSaveRecord } from './saves.js';
import { StorageApiError, invalidStorageRequest } from './storage-errors.js';

/**
 * A project sent from a person's computer is always a new project: one the
 * account already has is never replaced from a laptop, and a folder name
 * another project uses is refused, so no saved work is overwritten.
 */
export async function assertProjectUploadAllowed(env: Env, scope: AccountScope, projectId: string, projectFolder: string): Promise<void> {
  for (const { projectId: candidate, latest } of await readAccountProjects(env, scope)) {
    if (candidate === projectId && latest) {
      throw new StorageApiError(409, 'FRONT_DOOR_PROJECT_UPLOAD_EXISTS', `Renku Cloud already has this project (${latest.projectFolder}).`, 'Open it in Renku Cloud; a project is sent from a computer only once.');
    }
    if (latest?.projectFolder === projectFolder) {
      throw new StorageApiError(409, 'FRONT_DOOR_PROJECT_FOLDER_TAKEN', `Another Renku Cloud project uses the folder ${projectFolder}.`, 'Rename the project on this computer, then send it again.');
    }
  }
}

/** POST /projects/<projectId>/upload-check `{ projectFolder }`: the refusals above, before anything is sent. */
export async function checkProjectUpload(env: Env, scope: AccountScope, projectId: string, request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { projectFolder?: unknown } | null;
  if (typeof body?.projectFolder !== 'string' || body.projectFolder.length === 0) {
    throw invalidStorageRequest('Send { projectFolder } with the project folder name.');
  }
  await assertProjectUploadAllowed(env, scope, projectId, body.projectFolder);
  return Response.json({ allowed: true });
}

/**
 * POST /projects/<projectId>/saves/<saveId>/record for an uploaded project:
 * the refusals above again, then the same recording as the Saver's. If the
 * person's sandbox is awake and idle, it restarts after a final save so the
 * new project shows at once; otherwise it shows at the next wake.
 */
export async function recordUploadedProjectSave(env: Env, scope: AccountScope, projectId: string, saveId: string, request: Request): Promise<Response> {
  const body = readRecordSaveBody(await request.json());
  await assertProjectUploadAllowed(env, scope, projectId, body.projectFolder);
  const recorded = await recordSaveRecord(env, scope, projectId, saveId, { ...body, expectedLatest: null });
  const sandbox = await env.RENKU_SANDBOX.getByName(scope.accountId).showNewSaves();
  return Response.json({ recorded, sandbox }, { status: 201 });
}
