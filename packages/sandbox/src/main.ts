import { CloudStorageClient } from '@gorenku/studio-core/server/cloud-saves';
import { BusyState } from './activity/busy-state.js';
import { CommandRuns, bundledRenkuCli } from './agent-tools/command-runs.js';
import { LinksClient } from './links/links-client.js';
import { linkBundledDefaultModelList } from './processes/bundled-default-model-list.js';
import { applyCloudEnvironment } from './processes/cloud-environment.js';
import { CONTROL_PORT, readyRoute, saveRoute, startControlProcess, statusRoute } from './processes/control-process.js';
import { PROJECT_ARCHIVES_PATH, projectArchivesRoute } from './processes/control-routes/project-archives.js';
import { PROVIDER_INPUT_LINKS_PATH, providerInputLinksRoute } from './processes/control-routes/provider-input-links.js';
import { SAMPLE_FILM_PLACEMENT_PATH, sampleFilmPlacementRoute } from './processes/control-routes/sample-film-placement.js';
import { startMcpProcess } from './processes/mcp-process.js';
import { mediaFileRoute } from './processes/media-file-route.js';
import { createCloudPanelMediaDelivery, requirePublicOrigin } from './processes/panel-media-links.js';
import { Readiness } from './processes/readiness.js';
import { startStudioProcess } from './processes/studio-process.js';
import { dropToSandboxUser } from './project-folders/drop-privileges.js';
import { SANDBOX_USER, sandboxProjectFolderLayout } from './project-folders/folder-layout.js';
import { mountProjectFolders } from './project-folders/folder-mounts.js';
import { readSavedViewPin, type SavedViewPin } from './project-folders/saved-view-pin.js';
import { STORAGE_API_ORIGIN, Saver } from './saver/saver.js';

const log = (message: string) => process.stdout.write(`${message}\n`);
const startedAt = Date.now();
const busy = new BusyState();
const readiness = new Readiness();
const storage = new CloudStorageClient(STORAGE_API_ORIGIN);
const links = new LinksClient();
const layout = sandboxProjectFolderLayout();
const saver = new Saver(storage, busy, layout);
const wake: { pin: SavedViewPin | null } = { pin: null };

// The control port opens first so the Durable Object can watch the restore.
const control = await startControlProcess({
  'GET /ready': readyRoute(readiness),
  'GET /status': statusRoute(saver, busy),
  'POST /save': saveRoute(saver),
  'GET /media-file': mediaFileRoute(),
  [`POST ${PROVIDER_INPUT_LINKS_PATH}` as const]: providerInputLinksRoute({ storage, links }),
  [`POST ${PROJECT_ARCHIVES_PATH}` as const]: projectArchivesRoute({ storage, links, busy }),
  [`POST ${SAMPLE_FILM_PLACEMENT_PATH}` as const]: sampleFilmPlacementRoute({ storage, saver, layout, wake }),
});
log(`Renku sandbox control on ${CONTROL_PORT}; restoring`);

try {
  const pin = readSavedViewPin();
  await mountProjectFolders(layout, SANDBOX_USER);
  dropToSandboxUser(SANDBOX_USER);
  const publicOrigin = requirePublicOrigin();
  applyCloudEnvironment(publicOrigin);
  await saver.restore(pin);
  wake.pin = pin;
  log(`Renku sandbox restored in ${Date.now() - startedAt} ms`);
  await linkBundledDefaultModelList();
  const studio = await startStudioProcess({ log });
  const mcp = await startMcpProcess({
    panelMediaDelivery: createCloudPanelMediaDelivery(links, publicOrigin),
    agentTools: { runs: new CommandRuns(bundledRenkuCli(), busy), links, storage },
  });
  saver.start();
  readiness.ready();
  log(`Renku sandbox ready in ${Date.now() - startedAt} ms`);
  process.once('SIGTERM', () => {
    saver.stop();
    mcp.close();
    control.close();
    void saver.saveNow().finally(() => studio.stop().finally(() => process.exit(0)));
  });
} catch (error) {
  readiness.fail(error);
  log(`Renku sandbox could not start: ${error instanceof Error ? error.message : String(error)}`);
}
