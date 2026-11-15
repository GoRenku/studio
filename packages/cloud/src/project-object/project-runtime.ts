import type { CoreHost } from '@gorenku/studio-core/server';
import type { StudioServerApp } from '@gorenku/studio/server-app';
import { AccountStateClient } from '../account-state/account-state-client.js';
import { createProjectObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BUNDLED_PROJECT_MIGRATIONS, BUNDLED_PROJECT_TEMPLATE } from '../database/bundled-project-database.js';
import { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import { bundledSchemaStamp } from '../database/project-schema-stamp.js';
import { BlobRetention } from '../files/blob-retention.js';
import { PendingUploads } from '../files/pending-uploads.js';
import { projectBlobPrefix } from '../files/project-blob-keys.js';
import { createAssetPanelPages } from '../panels/asset-panel-pages.js';
import { createCloudPanelMediaDelivery, createImagesReferenceThumbnails } from '../panels/cloud-panel-media.js';
import { createCloudPanelServer } from '../panels/cloud-panel-server.js';
import { DurablePanelState } from '../panels/durable-panel-state.js';
import { ProjectPanels } from '../panels/project-panels.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { createCloudStudioApp } from '../studio/cloud-studio-app.js';
import { studioApiTokenFor } from '../studio/studio-api-token.js';
import { IncomingProject } from '../transfers/incoming-project.js';
import { OutgoingProject } from '../transfers/outgoing-project.js';
import { createAccountObjectClient, type AccountObjectClient } from './account-object-client.js';
import { LibrarySummaryReporter } from './library-summary.js';
import { ProjectCommands } from './project-commands.js';
import { ProjectFileLinks } from './project-file-links.js';
import type { ProjectIdentity } from './project-identity.js';
import { ProjectRestore } from './project-restore.js';

/**
 * What a ProjectObject runs on once it holds a Project: its database host,
 * Core, Studio and the Codex panels composed over it, its account, the
 * deletion of released blobs, old uploads and abandoned transfers on the
 * object's one alarm, its restores, and the Project's way in and out of a
 * computer.
 */
export interface ProjectRuntime {
  identity: ProjectIdentity;
  account: AccountObjectClient;
  databaseHost: DurableProjectDatabaseHost;
  coreHost: CoreHost;
  librarySummary: LibrarySummaryReporter;
  pendingUploads: PendingUploads;
  retention: BlobRetention;
  restore: ProjectRestore;
  fileLinks: ProjectFileLinks;
  commands: ProjectCommands;
  panels: ProjectPanels;
  incoming: IncomingProject;
  outgoing: OutgoingProject;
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
  /** Sets the object's one alarm for work that is due then, unless an earlier one is set. */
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
    sampleFilm: account.sampleFilm,
  });
  const panelState = new DurablePanelState({ kv: input.storage.kv });
  const panelPages = createAssetPanelPages(env.ASSETS);
  const librarySummary = new LibrarySummaryReporter({
    read: () => databaseHost.readLibrarySummary(),
    send: async (summary) => await account.recordProjectSummary(identity.projectId, summary),
  });
  const retention = new BlobRetention({
    storage: databaseHost.storage, bucket: env.RENKU_BUCKET, blobPrefix: projectBlobPrefix(identity), scheduleExpiry: input.scheduleExpiry,
  });
  const fileLinks = new ProjectFileLinks({ env, identity, files: databaseHost.files });
  const parts = {
    identity,
    account,
    databaseHost,
    coreHost,
    librarySummary,
    pendingUploads: new PendingUploads({ storage: databaseHost.storage, bucket: env.RENKU_BUCKET, files: databaseHost.files, scheduleExpiry: input.scheduleExpiry }),
    retention,
    restore: new ProjectRestore({ kv: input.storage.kv, retention, librarySummary, scheduleExpiry: input.scheduleExpiry }),
    fileLinks,
    incoming: new IncomingProject({
      storage: databaseHost.storage,
      bucket: env.RENKU_BUCKET,
      env,
      identity,
      databaseHost,
      template: BUNDLED_PROJECT_TEMPLATE,
      schema: bundledSchemaStamp(BUNDLED_PROJECT_TEMPLATE, BUNDLED_PROJECT_MIGRATIONS.schemaGeneration),
      scheduleExpiry: input.scheduleExpiry,
    }),
    outgoing: new OutgoingProject({
      storage: databaseHost.storage, files: databaseHost.files, fileLinks, identity, template: BUNDLED_PROJECT_TEMPLATE, databasePath: databaseHost.databasePath,
    }),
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
