import type { MediaModelDiscoveryRoute, MediaModelRoute } from './contracts.js';
import { asObject, assertUniqueRoutes, libraryError, MEDIA_MODEL_LIBRARY_MAX_BYTES, parseLibraryJson, parseMediaModelRoute, routeIdentity } from './document.js';
import { sha256 } from './personal-library.js';
import { readBoundedSkillFile } from '../skills/skill-files.js';

export async function readBundledRoutes(paths: readonly string[]): Promise<MediaModelRoute[]> {
  const routes: MediaModelRoute[] = [];
  for (const filePath of paths) {
    const bytes = await readBundledRouteIndex(filePath);
    const index = asObject(parseLibraryJson(bytes.toString('utf8')));
    if (!index || !Array.isArray(index.routes)) {
      throw libraryError('CORE_MEDIA_MODEL_LIBRARY_INVALID', `Invalid bundled route index: ${filePath}.`);
    }
    for (const value of index.routes) {
      const route = asObject(value);
      routes.push(parseMediaModelRoute({ provider: index.provider, apiId: route?.apiId, name: route?.name }));
    }
  }
  assertUniqueRoutes(routes);
  return routes;
}

/** A route index is a file the Skill ships, read where it is installed, never one of the person's documents. */
async function readBundledRouteIndex(filePath: string): Promise<Buffer> {
  const index = await readBoundedSkillFile(filePath, MEDIA_MODEL_LIBRARY_MAX_BYTES);
  if (index.kind === 'notAFile') {
    throw libraryError('CORE_MEDIA_MODEL_LIBRARY_PATH_INVALID', `Unsafe media model library path: ${index.realPath}.`);
  }
  if (index.kind === 'tooLarge') {
    throw libraryError('CORE_MEDIA_MODEL_LIBRARY_INVALID', 'Media model document must be a regular file no larger than 1 MiB.');
  }
  return index.bytes;
}

export function resolveMediaModels(bundled: MediaModelRoute[], personal: MediaModelRoute[]) {
  const merged = new Map<string, MediaModelDiscoveryRoute>();
  for (const route of bundled) {
    merged.set(routeIdentity(route), { ...route, source: 'bundled', hasBundledEntry: true });
  }
  for (const route of personal) {
    const key = routeIdentity(route);
    merged.set(key, { ...route, source: 'personal', hasBundledEntry: merged.has(key) });
  }
  const routes = [...merged.values()].sort((a, b) =>
    compare(a.provider, b.provider) || compare(a.apiId, b.apiId));
  const routeCatalogSha256 = sha256(JSON.stringify(routes.map(({ provider, apiId, name }) =>
    ({ provider, apiId, name }))));
  return { routes, routeCatalogSha256 };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : Number(a > b);
}
