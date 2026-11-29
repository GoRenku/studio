import { describe, expect, it } from 'vitest';
import { createStudioServerApp } from './app.js';
import type { StudioEdition } from './studio-edition.js';

/** Routes that only make sense on the person's computer, each with a request that reaches it. */
const COMPUTER_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['POST', '/studio-api/setup'],
  ['GET', '/studio-api/studio/update'],
  ['POST', '/studio-api/studio/update'],
  ['POST', '/studio-api/studio/shutdown'],
  ['GET', '/studio-api/provider-credentials'],
  ['PATCH', '/studio-api/provider-credentials'],
  ['GET', '/studio-api/telemetry'],
  ['PUT', '/studio-api/telemetry'],
  ['POST', '/studio-api/studio/events/project-resources-changed'],
  ['POST', '/studio-api/studio/events/generation-previews'],
  // A Project's routes that open a folder in the Finder.
  ['POST', '/studio-api/projects/movie/supporting-files/file_1/open-folder'],
  ['POST', '/studio-api/projects/movie/screenplay/fdx-update/open-folder'],
];

function openApp(edition: StudioEdition, cliNotificationToken?: string) {
  return createStudioServerApp({
    edition,
    token: { value: 'studio-token' },
    cliNotificationToken,
    providerAvailability: { read: async () => [] },
    providerCatalog: [],
  });
}

describe('Studio server composition', () => {
  it('serves the routes for this computer in the local edition, behind their tokens', async () => {
    const app = openApp('local', 'notification-token');
    for (const [method, path] of COMPUTER_ROUTES) {
      expect((await app.request(path, { method })).status, `${method} ${path}`).toBe(403);
    }
  });

  it('leaves the routes for this computer out of the cloud edition', async () => {
    const app = openApp('cloud');
    for (const [method, path] of COMPUTER_ROUTES) {
      expect((await app.request(path, { method })).status, `${method} ${path}`).toBe(404);
    }
    expect((await app.request('/studio-api/setup')).status).toBe(403);
    expect((await app.request('/studio-api/health')).status).toBe(200);
  });
});
