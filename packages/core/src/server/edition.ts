import { currentCoreHost } from './core-host/core-host.js';

/** Which Renku product Core runs in: a person's own computer, or Renku Cloud. */
export type RenkuEdition = 'local' | 'cloud';

/**
 * The edition a host runs Core in, as the place that composes Core says it.
 * Renku Cloud also names its public origin: the front door's address, where
 * the person opens Studio and its pages.
 */
export type CoreEdition =
  | { kind: 'local' }
  | { kind: 'cloud'; publicOrigin: string };

/** The edition of the work that is running now, from its host. */
export function currentRenkuEdition(): RenkuEdition {
  return currentCoreHost().edition.kind;
}
