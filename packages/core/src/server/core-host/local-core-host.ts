import { LocalProjectDatabaseHost } from '../database/host/local-project-database-host.js';
import type { CoreHost } from './core-host.js';

/** The host of the local edition: Projects in folders on this computer. */
export function createLocalCoreHost(): CoreHost {
  return { projects: new LocalProjectDatabaseHost() };
}
