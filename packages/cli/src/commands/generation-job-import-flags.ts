import type { GenerationJobImport, JsonValue } from '@gorenku/studio-core/client';
import { readJsonInput } from './command-io.js';
import { requiredFlag } from './structured-command.js';

/**
 * The recorded job an import names with `--job`, and the provider's receipt
 * for it, read from the `--receipt` file. Both flags go together.
 */
export async function readGenerationJobImport(flags: { job?: string; receipt?: string }): Promise<GenerationJobImport | undefined> {
  if (flags.job === undefined && flags.receipt === undefined) {
    return undefined;
  }
  return {
    jobId: requiredFlag(flags.job, '--job'),
    receipt: await readJsonInput(requiredFlag(flags.receipt, '--receipt')) as JsonValue,
  };
}
