import { isStructuredError } from '@gorenku/studio-diagnostics';
import { runWithCoreHost } from '@gorenku/studio-core/server';
import { errorResponse } from '../http/error-response.js';
import { projectNameInBody } from '../http/project-name-in-body.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import type { ProjectObject } from '../project-object/project-object.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import type { AccountRuntime } from './account-runtime.js';

/** A new Project's object, its identity assigned, before the Project is created in it. */
export interface NewProjectObject {
  projectId: string;
  project: DurableObjectStub<ProjectObject>;
  /** Forgets the Project and deletes its object's storage, when its creation did not succeed. */
  forget(): Promise<void>;
}

/**
 * Records a new Project under its name in the registry and gives it a new
 * ProjectObject that knows which Project it holds. A name the account uses
 * already, or one Core refuses, fails here with Core's error.
 */
export async function openNewProjectObject(runtime: AccountRuntime, env: Env, projectName: string): Promise<NewProjectObject> {
  const { projectId } = runtime.registry.allocate(projectName);
  const project = projectObjectOf(env, { accountId: runtime.accountId, projectId });
  const forget = async () => {
    runtime.registry.release(projectName, projectId);
    await unwrapRpc(project.deleteProject());
  };
  try {
    await unwrapRpc(project.assignIdentity({ accountId: runtime.accountId, projectId, projectName }));
  } catch (error) {
    await forget();
    throw error;
  }
  return { projectId, project, forget };
}

/**
 * `POST /studio-api/projects` in the cloud. The AccountObject records the new
 * Project under its name and gives it a new ProjectObject, whose Studio route
 * creates it (Studio reads the request, Core creates the Project from the
 * template). When creation does not succeed, the account forgets the Project
 * and the object's storage is deleted.
 */
export async function createProjectThroughObject(runtime: AccountRuntime, env: Env, request: Request): Promise<Response> {
  const body = await request.text();
  const forwarded = () => new Request(request.url, { method: request.method, headers: request.headers, body });
  const projectName = projectNameInBody(body);
  if (projectName === null) {
    // Studio's own route answers a request it cannot read.
    const app = await runtime.studioApp();
    return await runWithCoreHost(runtime.coreHost, () => app.fetch(forwarded()));
  }
  let created: NewProjectObject;
  try {
    created = await openNewProjectObject(runtime, env, projectName);
  } catch (error) {
    if (isStructuredError(error)) return errorResponse(400, error);
    throw error;
  }
  try {
    const response = await created.project.fetch(forwarded());
    if (!response.ok) await created.forget();
    return response;
  } catch (error) {
    await created.forget();
    throw error;
  }
}
