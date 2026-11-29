import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { NO_SAMPLE_FILM_PLACEMENT } from '../testing/sample-film-placements.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { readFocusedProjectName } from './studio-focus.js';
import type { StudioConnectionSockets } from '../account-state/studio-connection-sockets.js';

/** One tab's connection, open and pinging now. */
function openSocketsFor(browserSessionId: string): StudioConnectionSockets {
  return {
    broadcast: () => {},
    socketsOf: (id) => (id === browserSessionId ? [{ lastSeenMs: Date.now(), close: () => {} }] : []),
  };
}

describe('Studio\'s current focus in the AccountObject', () => {
  it('names the Project a live tab shows in Movie Studio without opening it, and none on the Project Library', async () => {
    const accountState = new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a', sockets: openSocketsFor('studio_browser_one') });
    const coreHost = createAccountObjectCoreHost({
    publicOrigin: 'https://renku.example',
      library: {
        listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
        deleteProject: async (projectName) => ({ projectFolder: `/renku-cloud/acct-a/${projectName}` }),
      },
      accountState,
      productFiles: new BundledProductFileSource({ visualLanguageCatalog: {}, skills: {} }),
      sampleFilm: NO_SAMPLE_FILM_PLACEMENT,
    });
    const now = new Date().toISOString();
    const tab = { browserSessionId: 'studio_browser_one', engagement: 'focused' as const, engagedAt: now, lastActivityAt: now, connection: 'open' as const, closedAt: null };

    await expect(readFocusedProjectName(coreHost)).resolves.toBeNull();
    accountState.studioBrowserSessions.save({
      ...tab,
      projectRef: { name: 'the-nave', id: 'project_nave', storageRoot: '/renku-cloud/acct-a' },
      focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
    });
    // The AccountObject holds no Project database, so naming the Project must not open it.
    await expect(readFocusedProjectName(coreHost)).resolves.toBe('the-nave');

    accountState.studioBrowserSessions.save({ ...tab, focus: { screen: 'projectLibrary' } });
    await expect(readFocusedProjectName(coreHost)).resolves.toBeNull();
  });
});
