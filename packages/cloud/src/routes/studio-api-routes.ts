/**
 * Which object answers a Studio API request. Studio's Hono routes are the same
 * code in every object; this table decides where each one runs:
 * - a Project's own routes run in that Project's ProjectObject;
 * - creating and deleting a Project run in the AccountObject, which keeps the
 *   Project registry and gives each Project its object;
 * - account routes whose Core code opens the Project their JSON body names
 *   run in that Project's object;
 * - Studio's current focus runs in the object of the Project it describes,
 *   which the AccountObject reads from the account's Studio events, and in
 *   the AccountObject when no tab shows a Project;
 * - every other route is the account's: the library, setup, default models,
 *   Studio events and focus, providers, the sample film, bootstrap and
 *   health. Studio's cloud edition has no routes for this computer (setup
 *   that picks a folder, updates, shutdown, provider keys, usage statistics),
 *   so the AccountObject answers those 404.
 */
export type StudioApiTarget =
  | { kind: 'account' }
  | { kind: 'projectCreation' }
  | { kind: 'projectDeletion'; projectName: string }
  | { kind: 'project'; projectName: string }
  | { kind: 'projectNamedInBody' }
  | { kind: 'focusedProject' };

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
  // Core describes the focused Project's selection from its database.
  { method: 'GET', path: '/studio-api/studio/events/current', target: () => ({ kind: 'focusedProject' }) },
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
