import { StructuredError } from '@gorenku/studio-diagnostics';
import type { CoreHost } from '@gorenku/studio-core/server';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { createCloudStudioApp } from '../studio/cloud-studio-app.js';
import { studioApiTokenFor } from '../studio/studio-api-token.js';
import type { StudioServerApp } from '@gorenku/studio/server-app';
import { CommandRuns } from './command-runs.js';
import { McpSessions } from './mcp-sessions.js';
import { ProjectRegistry } from './project-registry.js';

/** What an AccountObject runs on: its account, registry, account state, and Core and Studio composed over them. */
export interface AccountRuntime {
  accountId: string;
  registry: ProjectRegistry;
  accountState: AccountObjectStateStore;
  coreHost: CoreHost;
  mcpSessions: McpSessions;
  commandRuns: CommandRuns;
  studioApp(): Promise<StudioServerApp>;
}

function accountIdOf(ctx: DurableObjectState): string {
  const accountId = ctx.id.name;
  if (!accountId) {
    throw new StructuredError({
      code: 'CLOUD_ACCOUNT_OBJECT_UNNAMED',
      message: 'This account object was not reached by its account id.',
      suggestion: 'Reach account objects with ACCOUNT_OBJECT.getByName(accountId).',
    });
  }
  return accountId;
}

export function openAccountRuntime(ctx: DurableObjectState, env: Env): AccountRuntime {
  const accountId = accountIdOf(ctx);
  const accountState = new AccountObjectStateStore({ storage: ctx.storage, accountId });
  const registry = new ProjectRegistry({
    storage: ctx.storage,
    accountId,
    deleteProjectObject: async (projectId) => await unwrapRpc(projectObjectOf(env, { accountId, projectId }).deleteProject()),
  });
  let studioApp: Promise<StudioServerApp> | undefined;
  return {
    accountId,
    registry,
    accountState,
    coreHost: createAccountObjectCoreHost({ library: registry, accountState, productFiles: BUNDLED_PRODUCT_FILES, publicOrigin: env.PUBLIC_ORIGIN }),
    mcpSessions: new McpSessions({ storage: ctx.storage }),
    commandRuns: new CommandRuns(),
    studioApp: () => (studioApp ??= studioApiTokenFor(env, accountId).then(createCloudStudioApp)),
  };
}
