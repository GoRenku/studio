import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from './http/error-response.js';
import { serveCloudStatus, serveWaking } from './routes/cloud-pages.js';
import { routeAgentRequest } from './routes/mcp-proxy.js';
import { serveProtectedResourceMetadata } from './routes/oauth-metadata.js';
import { finishSignIn, signOut, startSignIn } from './routes/sign-in.js';
import { routeBrowserRequest } from './routes/studio-proxy.js';

export { RenkuSandbox } from './sandbox-object/renku-sandbox.js';
export { StorageApi } from './storage/storage-api.js';

type Route = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

/** Exact paths the front door answers itself; everything else is signed-in Studio traffic. */
const ROUTES: Readonly<Record<string, Route>> = {
  '/.well-known/oauth-protected-resource': serveProtectedResourceMetadata,
  '/.well-known/oauth-protected-resource/mcp': serveProtectedResourceMetadata,
  '/mcp': routeAgentRequest,
  '/cloud/sign-in': startSignIn,
  '/cloud/sign-in/callback': finishSignIn,
  '/cloud/sign-out': signOut,
  '/cloud/waking': serveWaking,
  '/cloud/status': serveCloudStatus,
};

const STATUS_FOR_CODE: Readonly<Record<string, number>> = {
  FRONT_DOOR_CLOUD_PAUSED: 503,
  FRONT_DOOR_DAILY_HOURS_REACHED: 503,
  FRONT_DOOR_SANDBOX_START_FAILED: 503,
  FRONT_DOOR_SANDBOX_START_TIMEOUT: 504,
};

export default {
  async fetch(request, env, ctx) {
    const route = ROUTES[new URL(request.url).pathname] ?? routeBrowserRequest;
    try {
      return await route(request, env, ctx);
    } catch (error) {
      console.error('Front door request failed', error);
      const failure = isStructuredError(error)
        ? error
        : new StructuredError({ code: 'FRONT_DOOR_INTERNAL', message: 'The Renku Cloud front door could not handle this request.', suggestion: 'Try again in a moment.' });
      return errorResponse(STATUS_FOR_CODE[failure.code] ?? 502, failure);
    }
  },
} satisfies ExportedHandler<Env>;
