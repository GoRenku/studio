import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { PANEL_PAGES_ASSET_FOLDER } from '../panels/asset-panel-pages.js';
import { routeLinkRequest } from './agent-links.js';
import { routeAgentRequest } from './agent-mcp.js';
import { routeProjectTransferRequest } from '../transfers/transfer-routes.js';
import { serveCloudStatus } from './cloud-pages.js';
import { rewindFromHistory, serveHistory, undoFromHistory } from './history.js';
import { serveProtectedResourceMetadata } from './oauth-metadata.js';
import { routeOperatorRequest } from './operator.js';
import { serveProjectArchive, serveProjectDownloads } from './project-downloads.js';
import { finishSignIn, signOut, startSignIn } from './sign-in.js';
import { routeStudioApiRequest } from './studio-api.js';
import { serveStudioWebApp } from './studio-web-app.js';

export type FrontDoorRoute = (request: Request, env: Env) => Promise<Response>;

/** Exact paths the front door answers itself. */
const EXACT_ROUTES: Readonly<Record<string, FrontDoorRoute>> = {
  '/.well-known/oauth-protected-resource': serveProtectedResourceMetadata,
  '/.well-known/oauth-protected-resource/mcp': serveProtectedResourceMetadata,
  '/cloud/sign-in': startSignIn,
  '/cloud/sign-in/callback': finishSignIn,
  '/cloud/sign-out': signOut,
  '/cloud/status': serveCloudStatus,
  '/cloud/history': serveHistory,
  '/cloud/history/rewind': rewindFromHistory,
  '/cloud/history/undo': undoFromHistory,
  '/cloud/downloads': serveProjectDownloads,
  '/cloud/downloads/archive': serveProjectArchive,
  '/cloud/project-transfers': routeProjectTransferRequest,
  '/mcp': routeAgentRequest,
};

/** The Codex panel pages are among the static assets for the ProjectObjects to read; no visitor is served them. */
async function servePanelPageNotFound(): Promise<Response> {
  return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
}

/** Path prefixes and who answers them. */
const PREFIX_ROUTES: ReadonlyArray<readonly [string, FrontDoorRoute]> = [
  ['/studio-api/', routeStudioApiRequest],
  ['/cloud/links/', routeLinkRequest],
  ['/cloud/project-transfers/', routeProjectTransferRequest],
  ['/operator/', routeOperatorRequest],
  [PANEL_PAGES_ASSET_FOLDER, servePanelPageNotFound],
];

/** The route for a path; every other path is Studio's web app. */
export function findFrontDoorRoute(pathname: string): FrontDoorRoute {
  return EXACT_ROUTES[pathname] ?? PREFIX_ROUTES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? serveStudioWebApp;
}
