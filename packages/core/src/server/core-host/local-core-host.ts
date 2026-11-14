import { LocalAccountStateStore } from '../account-state/local-account-state-store.js';
import { LocalProjectDatabaseHost } from '../database/host/local-project-database-host.js';
import { LocalProductFileSource } from '../product-files/local-product-file-source.js';
import type { CoreHost } from './core-host.js';

/**
 * The host of the local edition: Projects in folders, account state in
 * Renku's folders on this computer, the files that ship with Renku read
 * from disk, and the sample film downloaded from its GitHub release.
 */
export function createLocalCoreHost(): CoreHost {
  return {
    projects: new LocalProjectDatabaseHost(),
    account: (options) => new LocalAccountStateStore(options),
    productFiles: new LocalProductFileSource(),
    edition: { kind: 'local' },
    sampleFilm: { kind: 'download' },
  };
}
