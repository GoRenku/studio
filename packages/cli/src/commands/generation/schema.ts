import { StructuredError } from '@gorenku/studio-diagnostics';
import { createRenkuMediaEngine } from './provider-registry.js';
import { createCatalogContext } from './engine-context.js';
import { throwEngineError } from './engine-errors.js';
import type { GenerationCommandInput } from './command.js';
import { requiredFlag } from '../structured-command.js';
import { writeGenerationJsonOutput } from './json-output.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

export async function showGenerationSchema(input: GenerationCommandInput) {
  const provider = requiredFlag(input.flags.provider, '--provider');
  const model = requiredFlag(input.flags.model, '--model');
  const controller = new AbortController();
  try {
    const schema = await (input.runtime.mediaEngine ?? createRenkuMediaEngine()).readInputSchema(
      provider,
      model,
      await (input.runtime.createCatalogContext ?? createCatalogContext)({
        provider,
        providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
        homeDir: input.runtime.homeDir,
        signal: controller.signal,
      }),
    );
    if (!input.flags.output) {
      return schema;
    }
    const outputPath = await writeGenerationJsonOutput(input.flags.output, schema, 'generation schema');
    return { schema, outputPath };
  } catch (error) {
    if (error instanceof StructuredError) {
      throw error;
    }
    throwEngineError(error);
  }
}
