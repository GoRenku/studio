import { StructuredError } from '@gorenku/studio-diagnostics';
import type { CoreHost, PlacedSampleFilm } from '@gorenku/studio-core/server';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { placeSampleFilmInAccount } from '../sample-film/sample-film-placement.js';
import { createCloudStudioApp } from '../studio/cloud-studio-app.js';
import { studioApiTokenFor } from '../studio/studio-api-token.js';
import type { StudioServerApp } from '@gorenku/studio/server-app';
import { CommandRuns } from './command-runs.js';
import { McpSessions } from './mcp-sessions.js';
import { ProjectRegistry } from './project-registry.js';
import { ProjectRestores } from './project-restores.js';
import { AccountObjectStudioConnections, type StudioConnectionRuntime } from './studio-connections.js';

/** What an AccountObject runs on: its account, registry, the Projects' rewinds, account state, and Core and Studio composed over them. */
export interface AccountRuntime {
  accountId: string;
  registry: ProjectRegistry;
  restores: ProjectRestores;
  accountState: AccountObjectStateStore;
  coreHost: CoreHost;
  mcpSessions: McpSessions;
  commandRuns: CommandRuns;
  studioConnections: AccountObjectStudioConnections;
  /** The sample film placement running now, which a second start waits for. */
  sampleFilmPlacement: { running: Promise<PlacedSampleFilm> | null };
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
  const studioConnections: AccountObjectStudioConnections = new AccountObjectStudioConnections({
    ctx,
    studioApiToken: async () => (await studioApiTokenFor(env, accountId)).value,
    runtime: (): StudioConnectionRuntime => ({ presence: accountState.studioBrowserSessions, coreHost: runtime.coreHost }),
  });
  const accountState: AccountObjectStateStore = new AccountObjectStateStore({ storage: ctx.storage, accountId, sockets: studioConnections });
  const restores = new ProjectRestores({ storage: ctx.storage });
  const registry = new ProjectRegistry({
    storage: ctx.storage,
    accountId,
    deleteProjectObject: async (projectId) => {
      await unwrapRpc(projectObjectOf(env, { accountId, projectId }).deleteProject());
      restores.forgetProject(projectId);
    },
  });
  let studioApp: Promise<StudioServerApp> | undefined;
  const runtime: AccountRuntime = {
    accountId,
    registry,
    restores,
    accountState,
    coreHost: createAccountObjectCoreHost({
      library: registry,
      accountState,
      productFiles: BUNDLED_PRODUCT_FILES,
      publicOrigin: env.PUBLIC_ORIGIN,
      sampleFilm: { place: async () => await placeSampleFilmInAccount(runtime, env) },
    }),
    mcpSessions: new McpSessions({ storage: ctx.storage }),
    commandRuns: new CommandRuns(),
    studioConnections,
    sampleFilmPlacement: { running: null },
    studioApp: () => (studioApp ??= studioApiTokenFor(env, accountId).then(createCloudStudioApp)),
  };
  return runtime;
}
