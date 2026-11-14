import { LocalAccountStateStore } from '../account-state/local-account-state-store.js';
import { LocalProjectDatabaseHost } from '../database/host/local-project-database-host.js';
import type { CoreHost } from './core-host.js';

/** The host of the local edition: Projects in folders and account state in Renku's folders on this computer. */
export function createLocalCoreHost(): CoreHost {
  return {
    projects: new LocalProjectDatabaseHost(),
    account: (options) => new LocalAccountStateStore(options),
  };
}
