import type { GenerationCommandInput } from './command.js';
import { createCatalogContext } from './engine-context.js';
import { throwEngineError } from './engine-errors.js';
import { createRenkuMediaEngine } from './provider-registry.js';
import { requiredFlag } from '../structured-command.js';
import { readJsonInput } from '../command-io.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

/**
 * Stores a route's input schema that the agent read through the provider's own
 * tools, such as its MCP server's schema tool. From then on it is the route's
 * schema for schema show, validation and estimates. Recording again replaces it.
 */
export async function recordGenerationSchema(input: GenerationCommandInput) {
  const provider = requiredFlag(input.flags.provider, '--provider');
  const model = requiredFlag(input.flags.model, '--model');
  const file = Array.isArray(input.flags.file) ? input.flags.file.at(-1) : input.flags.file;
  const schema = await readJsonInput(requiredFlag(file, '--file'));
  try {
    const recorded = await (input.runtime.mediaEngine ?? createRenkuMediaEngine()).recordInputSchema(
      provider,
      model,
      schema,
      await (input.runtime.createCatalogContext ?? createCatalogContext)({
        provider,
        providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
        homeDir: input.runtime.homeDir,
        signal: new AbortController().signal,
      }),
    );
    return { provider, model, schema: recorded };
  } catch (error) {
    throwEngineError(error);
  }
}
