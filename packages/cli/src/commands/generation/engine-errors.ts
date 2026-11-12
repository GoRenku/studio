import { resolveRenkuStateDir } from '@gorenku/studio-core/server';
import { isEngineError, type EngineError } from '@gorenku/studio-engines';
import { StructuredError } from '@gorenku/studio-diagnostics';

export function throwEngineError(error: unknown): never {
  if (!isEngineError(error)) {
    throw error;
  }
  throw new StructuredError({
    code: error.code,
    message: error.message,
    suggestion: engineErrorSuggestion(error),
  });
}

/** What the user can do about an Engines error, when there is something to do. */
export function engineErrorSuggestion(error: EngineError): string | undefined {
  if (error.code === 'ENGINE_CATALOG_KEY_REQUIRED') {
    return catalogRecordSuggestion(error);
  }
  if (error.code === 'ENGINE_METADATA_CACHE_UNWRITABLE') {
    const stateDir = resolveRenkuStateDir();
    return `Renku needs write access to its state folder ${stateDir}. In a Codex permission profile, add "${stateDir}" = "write" under [permissions.<profile>.filesystem] in ~/.codex/config.toml, then start a new Codex thread.`;
  }
  if (!error.retryable) {
    return undefined;
  }
  return error.requestId
    ? `Retry recovery with provider request id ${error.requestId}.`
    : 'Retry after the provider becomes available.';
}

/** A catalog read that needs a key names what the agent can record instead, from the provider's own tools. */
function catalogRecordSuggestion(error: EngineError): string {
  const route = `--provider ${error.provider} --model ${error.model ?? '<model>'}`;
  const record = error.details !== null && typeof error.details === 'object' && !Array.isArray(error.details)
    ? error.details.record
    : undefined;
  return record === 'price'
    ? `Read the route's price with the provider's own tools, then save it with \`renku generation price record ${route} --file <price.json>\`.`
    : `Read the route's input schema with the provider's own tools, then save it with \`renku generation schema record ${route} --file <schema.json>\`.`;
}
