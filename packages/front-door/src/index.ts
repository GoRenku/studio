import { StructuredError } from '@gorenku/studio-diagnostics';
import { asStructuredError, errorResponse } from './http/error-response.js';
import { requestProjectArchive, serveProjectDownloads } from './pages/project-downloads.js';
import { serveCloudStatus, serveWaking } from './routes/cloud-pages.js';
import { restoreFromHistory, serveHistory } from './routes/history.js';
import { routeOperatorRequest } from './routes/operator.js';
import { PROJECT_UPLOADS_PREFIX, routeProjectUpload } from './routes/project-uploads.js';
import { serveDownloadLink, serveMediaLink, serveProviderInputLink, serveUploadLink } from './routes/links.js';
import { routeAgentRequest } from './routes/mcp-proxy.js';
import { serveProtectedResourceMetadata } from './routes/oauth-metadata.js';
import { finishSignIn, signOut, startSignIn } from './routes/sign-in.js';
import { routeBrowserRequest } from './routes/studio-proxy.js';
import { applyRetention, listAccountIds } from './storage/retention.js';

export { RenkuSandbox } from './sandbox-object/renku-sandbox.js';
export { FileViewApi } from './file-view/file-view-api.js';
export { LinksApi } from './links/links-api.js';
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
  '/cloud/history': serveHistory,
  '/cloud/history/restore': restoreFromHistory,
  '/cloud/downloads': serveProjectDownloads,
  '/cloud/downloads/archive': requestProjectArchive,
};

const STATUS_FOR_CODE: Readonly<Record<string, number>> = {
  FRONT_DOOR_CLOUD_PAUSED: 503,
  FRONT_DOOR_DAILY_HOURS_REACHED: 503,
  FRONT_DOOR_SANDBOX_START_FAILED: 503,
  FRONT_DOOR_SANDBOX_START_TIMEOUT: 504,
};

/** Path prefixes the front door answers itself; the rest of the path is a signed token. */
const PREFIX_ROUTES: ReadonlyArray<readonly [string, Route]> = [
  ['/cloud/links/media/', serveMediaLink],
  ['/cloud/links/download/', serveDownloadLink],
  ['/cloud/links/provider-input/', serveProviderInputLink],
  ['/cloud/links/upload/', serveUploadLink],
  ['/operator/', routeOperatorRequest],
  [`${PROJECT_UPLOADS_PREFIX}/`, routeProjectUpload],
];

function findRoute(pathname: string): Route {
  return ROUTES[pathname] ?? PREFIX_ROUTES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? routeBrowserRequest;
}

export default {
  async fetch(request, env, ctx) {
    const route = findRoute(new URL(request.url).pathname);
    try {
      return await route(request, env, ctx);
    } catch (error) {
      console.error('Front door request failed', error);
      const failure = asStructuredError(error)
        ?? new StructuredError({ code: 'FRONT_DOOR_INTERNAL', message: 'The Renku Cloud front door could not handle this request.', suggestion: 'Try again in a moment.' });
      return errorResponse(STATUS_FOR_CODE[failure.code] ?? 502, failure);
    }
  },

  /** Hourly: prune saves, unreferenced stored files, and expired temporary files and uploads. */
  async scheduled(_controller, env) {
    for (const accountId of await listAccountIds(env)) {
      const report = await applyRetention(env, { accountId });
      console.log(`Retention for ${accountId}`, JSON.stringify(report));
    }
  },
} satisfies ExportedHandler<Env>;
