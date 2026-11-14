import { createStudioCoordinationService, runWithCoreHost } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { NO_SAMPLE_FILM_PLACEMENT } from '../testing/sample-film-placements.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { readFocusedProjectName } from './studio-focus.js';

describe('Studio\'s current focus in the AccountObject', () => {
  it('names the Project a live tab shows in Movie Studio without opening it, and none on the Project Library', async () => {
    const coreHost = createAccountObjectCoreHost({
    publicOrigin: 'https://renku.example',
      library: {
        listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
        deleteProject: async (projectName) => ({ projectFolder: `/renku-cloud/acct-a/${projectName}` }),
      },
      accountState: new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a' }),
      productFiles: new BundledProductFileSource({ visualLanguageCatalog: {}, skills: {} }),
      sampleFilm: NO_SAMPLE_FILM_PLACEMENT,
    });
    const source = { kind: 'studio' as const, browserSessionId: 'studio_browser_one' };
    const report = (focus: Parameters<ReturnType<typeof createStudioCoordinationService>['appendStudioEvent']>[0]) =>
      runWithCoreHost(coreHost, () => createStudioCoordinationService().appendStudioEvent(focus));

    await expect(readFocusedProjectName(coreHost)).resolves.toBeNull();
    await report({
      type: 'studio.browserSessionActive',
      browserSessionId: 'studio_browser_one',
      activityKind: 'focused',
      projectRef: { name: 'the-nave', id: 'project_nave', storageRoot: '/renku-cloud/acct-a' },
      focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
      source,
    });
    // The AccountObject holds no Project database, so naming the Project must not open it.
    await expect(readFocusedProjectName(coreHost)).resolves.toBe('the-nave');

    await report({ type: 'studio.focusChanged', focus: { screen: 'projectLibrary' }, source });
    await expect(readFocusedProjectName(coreHost)).resolves.toBeNull();
  });
});
