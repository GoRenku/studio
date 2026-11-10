import { initializeRenkuSetup } from '@gorenku/studio-core/server';
import { startControlProcess, readyRoute } from './processes/control-process.js';
import { startMcpProcess } from './processes/mcp-process.js';
import { startStudioProcess } from './processes/studio-process.js';

const log = (message: string) => process.stdout.write(`${message}\n`);
const startedAt = Date.now();

await initializeRenkuSetup();
const studio = await startStudioProcess({ log });
const mcp = await startMcpProcess();
// The control port opens last: the Durable Object treats it as "ready".
const control = await startControlProcess({ 'GET /ready': readyRoute() });
log(`Renku sandbox ready in ${Date.now() - startedAt} ms`);

process.once('SIGTERM', () => {
  control.close();
  mcp.close();
  void studio.stop().finally(() => process.exit(0));
});
