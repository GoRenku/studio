import { StructuredError } from '@gorenku/studio-diagnostics';
import { resolveCurrentProject, type AccountProject } from './account-projects.js';
import type { AccountRuntime } from './account-runtime.js';
import type { McpSessionInitialize } from './mcp-sessions.js';

/** Where the front door sends one panel message of an MCP session: the session's saved initialize, and the Project whose object answers. */
export interface PanelMessageRoute {
  initialize: McpSessionInitialize;
  project: AccountProject;
}

function panelProjectNotFound(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PANEL_PROJECT_NOT_FOUND',
    message: `This account has no project named ${projectName}, so the panel cannot open.`,
    suggestion: 'Pass the name of one of your projects, or open one with renku_command ["project", "open", "<name>"].',
  });
}

function panelProjectRequired(): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_REQUIRED',
    message: 'No current project is open, and panels run in a project.',
    suggestion: 'Open one with renku_command ["project", "open", "<name>"].',
  });
}

/**
 * The Project whose object answers a panel message. A message that names a
 * Project (a panel opening's `project` argument) goes to that Project, which
 * the session then remembers: a panel's later messages name only the panel,
 * and must reach the object that keeps its records even after the current
 * Project changes. A message that names none goes to the Project the session
 * remembers, while the account still has it, and otherwise to the current
 * Project. Null when the session is not known.
 */
export async function routePanelMessage(runtime: AccountRuntime, sessionId: string, namedProject: string | null): Promise<PanelMessageRoute | null> {
  const initialize = runtime.mcpSessions.read(sessionId);
  if (!initialize) return null;
  if (namedProject !== null) {
    const registered = runtime.registry.resolve(namedProject);
    if (!registered) throw panelProjectNotFound(namedProject);
    const project = { projectName: namedProject, projectId: registered.projectId };
    runtime.mcpSessions.rememberPanelProject(sessionId, project);
    return { initialize, project };
  }
  const remembered = runtime.mcpSessions.panelProject(sessionId);
  if (remembered && runtime.registry.resolve(remembered.projectName)?.projectId === remembered.projectId) {
    return { initialize, project: remembered };
  }
  const current = await resolveCurrentProject(runtime);
  if (!current) throw panelProjectRequired();
  return { initialize, project: current };
}
