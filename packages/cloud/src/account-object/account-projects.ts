import { runWithCoreHost } from '@gorenku/studio-core/server';
import { readCurrentProject } from '@gorenku/studio-core/server/project-selection';
import type { RenkuCommandTarget } from '@gorenku/studio-cli/runtime-composition';
import type { AccountRuntime } from './account-runtime.js';
import { readFocusedProjectName } from './studio-focus.js';

/** A Project of the account, by name, with the id of its ProjectObject. */
export interface AccountProject {
  projectName: string;
  projectId: string;
}

function inRegistry(runtime: AccountRuntime, projectName: string | null | undefined): AccountProject | null {
  if (!projectName) return null;
  const registered = runtime.registry.resolve(projectName);
  return registered ? { projectName, projectId: registered.projectId } : null;
}

/** The account's current Project, as Core keeps it in the account state, when the account still has it. */
export async function resolveCurrentProject(runtime: AccountRuntime): Promise<AccountProject | null> {
  const current = await runWithCoreHost(runtime.coreHost, () => readCurrentProject());
  return inRegistry(runtime, current?.projectName);
}

/**
 * The Project a command needs, as the account has it now: the one it names,
 * the current one, or the one Studio's focus shows. Null when the command
 * needs the account alone, or names a Project the account does not have;
 * the AccountObject runs it then, and Core answers as it does on a person's
 * own computer.
 */
export async function resolveTargetProject(runtime: AccountRuntime, target: Exclude<RenkuCommandTarget, { kind: 'newProject' }>): Promise<AccountProject | null> {
  if (target.kind === 'namedProject') return inRegistry(runtime, target.projectName);
  if (target.kind === 'currentProject') return await resolveCurrentProject(runtime);
  if (target.kind === 'focusedProject') return inRegistry(runtime, await readFocusedProjectName(runtime.coreHost));
  return null;
}
