import type { RenkuAiApp } from '@gorenku/studio-core/server';
import type { AccountObject } from '../account-object/account-object.js';
import type { AccountProject } from '../account-object/account-projects.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import type { ProjectObject } from '../project-object/project-object.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import type { PluginUpdateNotice } from './plugin-release.js';
import { toolError } from './tool-results.js';

/** What the agent tools of one MCP request work with: the Worker's bindings, the signed-in account, its AI app and plugin notice. */
export interface AgentToolContext {
  env: Env;
  accountId: string;
  account: DurableObjectStub<AccountObject>;
  /** The AI app of the MCP session, from the client name it gave when it opened. */
  aiApp(): RenkuAiApp;
  /** What the agent is told about the person's Renku Cloud plugin; null when nothing. */
  pluginUpdateNotice: PluginUpdateNotice | null;
}

/** The current Project's object, which renku_upload, renku_download and renku_view work in. */
export async function requireCurrentProject(context: AgentToolContext): Promise<{ project: AccountProject; object: DurableObjectStub<ProjectObject> }> {
  const project = await unwrapRpc(context.account.currentProject());
  if (!project) {
    throw toolError('CLOUD_PROJECT_REQUIRED', 'No current project is open.', 'Open one with renku_command ["project", "open", "<name>"].');
  }
  return { project, object: projectObjectOf(context.env, { accountId: context.accountId, projectId: project.projectId }) };
}
