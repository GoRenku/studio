import { routeLinkRequest } from './agent-links.js';
import { routeAgentRequest } from './agent-mcp.js';
import { serveCloudStatus } from './cloud-pages.js';
import { serveProtectedResourceMetadata } from './oauth-metadata.js';
import { routeOperatorRequest } from './operator.js';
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
  '/mcp': routeAgentRequest,
};

/** Path prefixes and who answers them. */
const PREFIX_ROUTES: ReadonlyArray<readonly [string, FrontDoorRoute]> = [
  ['/studio-api/', routeStudioApiRequest],
  ['/cloud/links/', routeLinkRequest],
  ['/operator/', routeOperatorRequest],
];

/** The route for a path; every other path is Studio's web app. */
export function findFrontDoorRoute(pathname: string): FrontDoorRoute {
  return EXACT_ROUTES[pathname] ?? PREFIX_ROUTES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? serveStudioWebApp;
}
