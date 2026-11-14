import type { ProjectTransferFinished, ProjectTransferStart, ProjectTransferStarted } from '@gorenku/studio-core/server';
import type { AccountRuntime } from '../account-object/account-runtime.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import type { ProjectObject } from '../project-object/project-object.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { projectTransferInvalid, projectTransferNotFound, projectTransferTargetExists } from './transfer-errors.js';

/**
 * The AccountObject's part of `renku cloud upload`: the name is taken for
 * the transfer and given a new ProjectObject that knows the Project it will
 * hold; a transfer of that name that did not finish goes on in its object.
 * The Project joins the registry, and so the library, when it finishes.
 */
export async function startIncomingTransfer(runtime: AccountRuntime, env: Env, start: ProjectTransferStart): Promise<ProjectTransferStarted> {
  if (typeof start?.projectName !== 'string' || typeof start.schema !== 'object' || !Array.isArray(start.blobs)) {
    throw projectTransferInvalid('A transfer starts with a projectName, the schema its database is at and the file contents it brings.');
  }
  const { projectName } = start;
  const { projectId, resumed } = runtime.registry.reserveIncoming(projectName);
  const project = projectObjectOf(env, { accountId: runtime.accountId, projectId });
  if (resumed && (await unwrapRpc(project.incomingTransferArrived()))) {
    // The Project arrived, but its last step did not reach the registry.
    await registerArrived(runtime, project, projectName, projectId);
    throw projectTransferTargetExists(projectName);
  }
  try {
    if (!resumed) await unwrapRpc(project.assignIdentity({ accountId: runtime.accountId, projectId, projectName }));
    const { uploads } = await unwrapRpc(project.startIncomingTransfer({ schema: start.schema, blobs: start.blobs }));
    return { projectName, resumed, uploads };
  } catch (error) {
    if (!resumed) {
      runtime.registry.releaseIncoming(projectName, projectId);
      await unwrapRpc(project.deleteProject());
    }
    throw error;
  }
}

/** The object of a Project on its way in, for its rows and file index. */
export function incomingProjectId(runtime: AccountRuntime, projectName: string): string {
  const incoming = runtime.registry.incoming(projectName);
  if (!incoming) throw projectTransferNotFound(projectName);
  return incoming.projectId;
}

/** The last step: the object writes the Project, then it joins the registry with its summary. */
export async function finishIncomingTransfer(runtime: AccountRuntime, env: Env, projectName: string): Promise<ProjectTransferFinished> {
  const projectId = incomingProjectId(runtime, projectName);
  const project = projectObjectOf(env, { accountId: runtime.accountId, projectId });
  const report = await unwrapRpc(project.finishIncomingTransfer());
  await registerArrived(runtime, project, projectName, projectId);
  return { projectName, ...report };
}

async function registerArrived(runtime: AccountRuntime, project: DurableObjectStub<ProjectObject>, projectName: string, projectId: string): Promise<void> {
  const summary = await unwrapRpc(project.summary());
  runtime.registry.registerIncoming(projectName, projectId);
  runtime.registry.recordSummary(projectId, summary);
}
