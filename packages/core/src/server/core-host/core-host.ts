import { AsyncLocalStorage } from 'node:async_hooks';
import type { ProjectDatabaseHost } from '../database/host/project-database-host.js';
import { ProjectDataError } from '../project-data-error.js';

/** What Core needs from the place it runs. */
export interface CoreHost {
  projects: ProjectDatabaseHost;
}

const requestHosts = new AsyncLocalStorage<CoreHost>();
let processHost: CoreHost | null = null;

/**
 * Installs the host of a process that serves one Renku installation, such as
 * the CLI, the local Studio server or the Codex panel server. Call it once,
 * at startup, before Core runs.
 */
export function installProcessCoreHost(host: CoreHost): void {
  processHost = host;
}

/**
 * Runs work with a host of its own. The cloud edition runs every request this
 * way, because one isolate serves several Projects at the same time.
 */
export function runWithCoreHost<T>(host: CoreHost, work: () => T): T {
  return requestHosts.run(host, work);
}

/** The host of the work that is running now. */
export function currentCoreHost(): CoreHost {
  const host = requestHosts.getStore() ?? processHost;
  if (!host) {
    throw new ProjectDataError('CORE_HOST_MISSING', 'Core ran without a host, so it cannot open a Project.', {
      suggestion: 'Install a host where Core is composed: installProcessCoreHost at process startup, or runWithCoreHost per request.',
    });
  }
  return host;
}
