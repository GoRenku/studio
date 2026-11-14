import type { AccountStateStore, CoreHost, ProductFileSource } from '@gorenku/studio-core/server';
import type { AccountProjectLibrary } from '../database/account-project-library.js';
import { AccountObjectProjectDatabaseHost } from '../database/account-object-project-database-host.js';
import type { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';

/**
 * The CoreHost a ProjectObject runs Core with: its own Project's database and
 * files, the account's state through the AccountObject, and the files that
 * ship with Renku from the Worker bundle. The cloud binds account state to
 * the signed-in account, so `account` ignores its options.
 */
export function createProjectObjectCoreHost(input: {
  projects: DurableProjectDatabaseHost;
  accountState: AccountStateStore;
  productFiles: ProductFileSource;
}): CoreHost {
  return { projects: input.projects, account: () => input.accountState, productFiles: input.productFiles };
}

/**
 * The CoreHost an AccountObject runs Core with: the account's Project Library
 * through its registry, the account state it keeps itself, and the files
 * that ship with Renku from the Worker bundle.
 */
export function createAccountObjectCoreHost(input: {
  library: AccountProjectLibrary;
  accountState: AccountStateStore;
  productFiles: ProductFileSource;
}): CoreHost {
  return { projects: new AccountObjectProjectDatabaseHost(input.library), account: () => input.accountState, productFiles: input.productFiles };
}
