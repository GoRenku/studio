import type { CoreHost } from '@gorenku/studio-core/server';
import type { StudioServerApp } from '@gorenku/studio/server-app';
import { AccountStateClient } from '../account-state/account-state-client.js';
import { createProjectObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BUNDLED_PROJECT_MIGRATIONS, BUNDLED_PROJECT_TEMPLATE } from '../database/bundled-project-database.js';
import { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import { PendingUploads } from '../files/pending-uploads.js';
import { createAssetPanelPages } from '../panels/asset-panel-pages.js';
import { createCloudPanelMediaDelivery, createImagesReferenceThumbnails } from '../panels/cloud-panel-media.js';
import { createCloudPanelServer } from '../panels/cloud-panel-server.js';
import { DurablePanelState } from '../panels/durable-panel-state.js';
import { ProjectPanels } from '../panels/project-panels.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { createCloudStudioApp } from '../studio/cloud-studio-app.js';
import { studioApiTokenFor } from '../studio/studio-api-token.js';
import { createAccountObjectClient } from './account-object-client.js';
import { LibrarySummaryReporter } from './library-summary.js';
import { ProjectCommands } from './project-commands.js';
import { ProjectFileLinks } from './project-file-links.js';
import type { ProjectIdentity } from './project-identity.js';

/** What a ProjectObject runs on once it holds a Project: its database host, Core, Studio and the Codex panels composed over it, and its account. */
export interface ProjectRuntime {
  identity: ProjectIdentity;
  databaseHost: DurableProjectDatabaseHost;
  coreHost: CoreHost;
  librarySummary: LibrarySummaryReporter;
  pendingUploads: PendingUploads;
  fileLinks: ProjectFileLinks;
  commands: ProjectCommands;
  panels: ProjectPanels;
  studioApp(): Promise<StudioServerApp>;
}

/**
 * Composes the runtime of the Project this object holds and readies its
 * database (file index tables, bundled migrations). The caller runs this
 * inside `blockConcurrencyWhile`, so no request sees an unprepared database.
 */
export async function openProjectRuntime(input: {
  storage: DurableObjectStorage;
  env: Env;
  identity: ProjectIdentity;
  /** Sets the object's alarm for a pending upload's deletion or a panel record's expiry, unless an earlier one is set. */
  scheduleExpiry(atMs: number): Promise<void>;
}): Promise<ProjectRuntime> {
  const { env, identity } = input;
  const account = createAccountObjectClient(env, identity.accountId);
  const databaseHost = new DurableProjectDatabaseHost({
    storage: input.storage,
    bucket: env.RENKU_BUCKET,
    accountId: identity.accountId,
    projectId: identity.projectId,
    projectName: identity.projectName,
    projectTemplate: BUNDLED_PROJECT_TEMPLATE,
    migrations: BUNDLED_PROJECT_MIGRATIONS,
    library: account.library,
  });
  await databaseHost.prepare();
  let studioApp: Promise<StudioServerApp> | undefined;
  const coreHost = createProjectObjectCoreHost({
    projects: databaseHost,
    accountState: new AccountStateClient({ rpc: account.accountState, accountId: identity.accountId }),
    productFiles: BUNDLED_PRODUCT_FILES,
    publicOrigin: env.PUBLIC_ORIGIN,
  });
  const panelState = new DurablePanelState({ kv: input.storage.kv });
  const panelPages = createAssetPanelPages(env.ASSETS);
  const parts = {
    identity,
    databaseHost,
    coreHost,
    librarySummary: new LibrarySummaryReporter({
      read: () => databaseHost.readLibrarySummary(),
      send: async (summary) => await account.recordProjectSummary(identity.projectId, summary),
    }),
    pendingUploads: new PendingUploads({ storage: databaseHost.storage, bucket: env.RENKU_BUCKET, files: databaseHost.files, scheduleExpiry: input.scheduleExpiry }),
    fileLinks: new ProjectFileLinks({ env, identity, files: databaseHost.files }),
    panels: new ProjectPanels({
      coreHost,
      state: panelState,
      scheduleExpiry: input.scheduleExpiry,
      createServer: () => createCloudPanelServer({
        panelPages,
        panelState,
        panelMediaDelivery: createCloudPanelMediaDelivery({ env, accountId: identity.accountId }),
        referenceThumbnails: createImagesReferenceThumbnails({ bucket: env.RENKU_BUCKET, bindings: env }),
      }),
    }),
    studioApp: () => (studioApp ??= studioApiTokenFor(env, identity.accountId).then(createCloudStudioApp)),
  };
  return { ...parts, commands: new ProjectCommands(parts) };
}
