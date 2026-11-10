import { proxyMcp } from './routes/mcp-proxy.js';
import { proxyStudio } from './routes/studio-proxy.js';

export { RenkuSandbox } from './sandbox-object/renku-sandbox.js';

// Slice 1 runs only under `wrangler dev`, with one local account. Sign-in replaces this in slice 2.
const LOCAL_ACCOUNT_ID = 'local-operator';

export default {
  async fetch(request, env) {
    const sandbox = env.RENKU_SANDBOX.getByName(LOCAL_ACCOUNT_ID);
    if (new URL(request.url).pathname === '/mcp') {
      return await proxyMcp(request, sandbox);
    }
    return await proxyStudio(request, sandbox);
  },
} satisfies ExportedHandler<Env>;
