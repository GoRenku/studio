import { BusyState } from './activity/busy-state.js';
import { CommandRuns, bundledRenkuCli } from './agent-tools/command-runs.js';
import { LinksClient } from './links/links-client.js';
import { CONTROL_PORT, readyRoute, saveRoute, startControlProcess, statusRoute } from './processes/control-process.js';
import { startMcpProcess } from './processes/mcp-process.js';
import { mediaFileRoute } from './processes/media-file-route.js';
import { createCloudPanelMediaDelivery, requirePublicOrigin } from './processes/panel-media-links.js';
import { Readiness } from './processes/readiness.js';
import { startStudioProcess } from './processes/studio-process.js';
import { Saver } from './saver/saver.js';
import { StorageClient } from './saver/storage-client.js';

const log = (message: string) => process.stdout.write(`${message}\n`);
const startedAt = Date.now();
const busy = new BusyState();
const readiness = new Readiness();
const storage = new StorageClient();
const saver = new Saver(storage, busy);

// The control port opens first so the Durable Object can watch the restore.
const control = await startControlProcess({
  'GET /ready': readyRoute(readiness),
  'GET /status': statusRoute(saver, busy),
  'POST /save': saveRoute(saver),
  'GET /media-file': mediaFileRoute(),
});
log(`Renku sandbox control on ${CONTROL_PORT}; restoring`);

try {
  await saver.restore();
  log(`Renku sandbox restored in ${Date.now() - startedAt} ms`);
  const studio = await startStudioProcess({ log });
  const links = new LinksClient();
  const mcp = await startMcpProcess({
    panelMediaDelivery: createCloudPanelMediaDelivery(links, requirePublicOrigin()),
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
