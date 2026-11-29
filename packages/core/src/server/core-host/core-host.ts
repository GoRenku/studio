import { AsyncLocalStorage } from 'node:async_hooks';
import type { AccountStateStore } from '../account-state/account-state-store.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import type { ProjectDatabaseHost } from '../database/host/project-database-host.js';
import type { CoreEdition } from '../edition.js';
import type { ProductFileSource } from '../product-files/product-file-source.js';
import { ProjectDataError } from '../project-data-error.js';
import type { SampleFilmSource } from '../sample-film/sample-film-source.js';

/** What Core needs from the place it runs. */
export interface CoreHost {
  projects: ProjectDatabaseHost;
  /**
   * The state of the account Core works for. The local edition keeps it in
   * the Renku folders of `options.homeDir` (or this user's); the cloud edition
   * binds it to the signed-in account and ignores `options`.
   */
  account(options: RenkuConfigPathOptions): AccountStateStore;
  /** The files that ship with Renku: the visual-language catalog and Renku's Skills. */
  productFiles: ProductFileSource;
  /** The edition Core runs in; Renku Cloud's also names its public origin. */
  edition: CoreEdition;
  /** Where the sample film comes from: downloaded on a person's computer, placed by Renku Cloud. */
  sampleFilm: SampleFilmSource;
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
    throw new ProjectDataError('CORE_HOST_MISSING', 'Core ran without a host, so it cannot open a Project, account state or the files that ship with Renku.', {
      suggestion: 'Install a host where Core is composed: installProcessCoreHost at process startup, or runWithCoreHost per request.',
    });
  }
  return host;
}
