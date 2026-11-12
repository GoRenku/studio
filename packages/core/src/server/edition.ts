import { StructuredError } from '@gorenku/studio-diagnostics';

/** Which Renku product this process runs in: a person's own computer, or Renku Cloud. */
export type RenkuEdition = 'local' | 'cloud';

/**
 * Reads the edition from `RENKU_EDITION`, which the cloud sandbox sets to
 * `cloud` for every process it starts. Local installs leave it unset. Any
 * other value is a broken setup and fails clearly instead of guessing.
 */
export function readRenkuEdition(value: string | undefined = process.env.RENKU_EDITION): RenkuEdition {
  if (value === undefined) {
    return 'local';
  }
  if (value === 'cloud') {
    return 'cloud';
  }
  throw new StructuredError({
    code: 'CORE_EDITION_INVALID',
    message: `RENKU_EDITION must be "cloud" or unset, not "${value}".`,
    suggestion: 'Unset RENKU_EDITION on your own computer; only the Renku Cloud sandbox sets it, to "cloud".',
  });
}
