/**
 * Which object answers a Studio API request. Studio's Hono routes are the same
 * code in every object; this table decides where each one runs:
 * - a Project's own routes run in that Project's ProjectObject;
 * - creating and deleting a Project run in the AccountObject, which keeps the
 *   Project registry and gives each Project its object;
 * - account routes whose Core code opens the Project their JSON body names
 *   run in that Project's object;
 * - every other route is the account's: the library, setup, settings and
 *   default models, the star note's state, Studio events and focus, providers,
 *   telemetry, the sample film, bootstrap and health.
 */
export type StudioApiTarget =
  | { kind: 'account' }
  | { kind: 'projectCreation' }
  | { kind: 'projectDeletion'; projectName: string }
  | { kind: 'project'; projectName: string }
  | { kind: 'projectNamedInBody' };

type PathParameters = { projectName?: string };

interface StudioApiRoute {
  /** Any method when absent. */
  method?: string;
  /** Path segments; `:projectName` takes one segment, a final `*` one or more. */
  path: string;
  target: (parameters: PathParameters) => StudioApiTarget;
}

function projectFromPath(parameters: PathParameters): StudioApiTarget {
  return { kind: 'project', projectName: parameters.projectName! };
}

const STUDIO_API_ROUTES: readonly StudioApiRoute[] = [
  { method: 'POST', path: '/studio-api/projects', target: () => ({ kind: 'projectCreation' }) },
  { method: 'DELETE', path: '/studio-api/projects/:projectName', target: (parameters) => ({ kind: 'projectDeletion', projectName: parameters.projectName! }) },
  { path: '/studio-api/projects/:projectName', target: projectFromPath },
  { path: '/studio-api/projects/:projectName/*', target: projectFromPath },
  // Core's star note reads the Project's generation activity.
  { method: 'POST', path: '/studio-api/star-note', target: () => ({ kind: 'projectNamedInBody' }) },
  // Core validates a focus request against the Project's shell and selection.
  { method: 'POST', path: '/studio-api/studio/events/focus-requests/validate', target: () => ({ kind: 'projectNamedInBody' }) },
  { path: '/studio-api/*', target: () => ({ kind: 'account' }) },
];

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function matchPath(pattern: string, pathname: string): PathParameters | null {
  const expected = pattern.split('/');
  const actual = pathname.split('/');
  const parameters: PathParameters = {};
  for (const [index, segment] of expected.entries()) {
    if (segment === '*') return actual.length > index && actual.slice(index).some(Boolean) ? parameters : null;
    const value = actual[index];
    if (segment === ':projectName' && value) parameters.projectName = decodeSegment(value);
    else if (segment !== value) return null;
  }
  return actual.length === expected.length ? parameters : null;
}

/** The object that answers a Studio API request, by the first route of the table that matches it. */
export function studioApiTarget(method: string, pathname: string): StudioApiTarget {
  for (const route of STUDIO_API_ROUTES) {
    if (route.method !== undefined && route.method !== method) continue;
    const parameters = matchPath(route.path, pathname);
    if (parameters) return route.target(parameters);
  }
  return { kind: 'account' };
}
