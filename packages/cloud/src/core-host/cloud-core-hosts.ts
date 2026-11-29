import type { AccountStateStore, CoreHost, ProductFileSource, SampleFilmPlacement } from '@gorenku/studio-core/server';
import type { AccountProjectLibrary } from '../database/account-project-library.js';
import { AccountObjectProjectDatabaseHost } from '../database/account-object-project-database-host.js';
import type { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';

/**
 * The CoreHost a ProjectObject runs Core with: its own Project's database and
 * files, the account's state through the AccountObject, and the files that
 * ship with Renku from the Worker bundle. The cloud binds account state to
 * the signed-in account, so `account` ignores its options. The edition is
 * Renku Cloud's, at the front door's public origin, and the sample film is
 * placed by the account's AccountObject.
 */
export function createProjectObjectCoreHost(input: {
  projects: DurableProjectDatabaseHost;
  accountState: AccountStateStore;
  productFiles: ProductFileSource;
  /** The front door's address, where the person opens Studio. */
  publicOrigin: string;
  sampleFilm: SampleFilmPlacement;
}): CoreHost {
  return {
    projects: input.projects,
    account: () => input.accountState,
    productFiles: input.productFiles,
    edition: { kind: 'cloud', publicOrigin: input.publicOrigin },
    sampleFilm: { kind: 'placement', placement: input.sampleFilm },
  };
}

/**
 * The CoreHost an AccountObject runs Core with: the account's Project Library
 * through its registry, the account state it keeps itself, the files that
 * ship with Renku from the Worker bundle, and its own placement of the
 * published sample film.
 */
export function createAccountObjectCoreHost(input: {
  library: AccountProjectLibrary;
  accountState: AccountStateStore;
  productFiles: ProductFileSource;
  /** The front door's address, where the person opens Studio. */
  publicOrigin: string;
  sampleFilm: SampleFilmPlacement;
}): CoreHost {
  return {
    projects: new AccountObjectProjectDatabaseHost(input.library),
    account: () => input.accountState,
    productFiles: input.productFiles,
    edition: { kind: 'cloud', publicOrigin: input.publicOrigin },
    sampleFilm: { kind: 'placement', placement: input.sampleFilm },
  };
}
