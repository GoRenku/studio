import type {
  MediaProvider,
  ProviderCatalogContext,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import { findLocalMediaFiles } from '../../media/local-files.js';
import { readRecordedInputSchema } from '../../media/recorded-input-schemas.js';
import { EngineError } from '../../shared/errors.js';
import { validateJsonSchema } from '../../shared/json-schema-validation.js';
import { buildElevenLabsNativeRequest, elevenLabsInput } from './native-request.js';
import { resolveElevenLabsOperation } from './operations/registry.js';
import type { ProviderDescriptor } from '../../provider-catalog/contracts.js';

export const ELEVENLABS_PROVIDER: ProviderDescriptor = {
  id: 'elevenlabs',
  label: 'ElevenLabs',
  environmentVariable: 'ELEVENLABS_API_KEY',
  mediaKinds: ['audio'],
  temporaryMediaHosts: [],
};

export function createElevenLabsMediaProvider(): MediaProvider {
  return {
    id: ELEVENLABS_PROVIDER.id,
    label: ELEVENLABS_PROVIDER.label,
    cloudGeneration: 'provider-mcp',
    async readInputSchema(model) {
      const { operation } = resolveElevenLabsOperation(model);
      if (operation.inputSchema === undefined) {
        throw new EngineError(
          'ENGINE_INPUT_SCHEMA_UNAVAILABLE',
          `ElevenLabs does not expose an input schema for ${model}.`,
          { provider: 'elevenlabs', model },
        );
      }
      return operation.inputSchema;
    },
    async validate(request, context) {
      await validateRequest(request, context);
    },
    promptField(model) {
      return resolveElevenLabsOperation(model).kind === 'music' ? 'prompt' : null;
    },
    buildNativeRequest(request) {
      return buildElevenLabsNativeRequest(request);
    },
    async execute(request, context): Promise<ProviderExecutionResult> {
      requireCredential(request.model, context);
      const { input, operation, target } = await validateRequest(request, context);
      return operation.execute(input, target, context);
    },
  };
}

/**
 * ElevenLabs has no schema catalog: its routes are checked by Renku's own
 * operation contracts, which need no key. A recorded schema, when present, is
 * the route's schema instead (see `readRouteInputSchema`).
 */
async function validateRequest(request: ProviderRequest, context: ProviderCatalogContext) {
  if (findLocalMediaFiles(request.input).length > 0) {
    throw new EngineError(
      'ENGINE_LOCAL_MEDIA_INVALID',
      'ElevenLabs generation requests do not accept local-media markers.',
      { provider: 'elevenlabs', model: request.model },
    );
  }
  const input = elevenLabsInput(request);
  const { operation, target } = resolveElevenLabsOperation(request.model);
  const recorded = await readRecordedInputSchema({ provider: 'elevenlabs', model: request.model, context });
  if (recorded === null) {
    operation.validate(input, target);
  } else {
    validateJsonSchema({ provider: 'elevenlabs', model: request.model, schema: recorded, value: input });
  }
  return { input, operation, target };
}

function requireCredential(model: string, context: ProviderExecutionContext): void {
  if (!context.credential) {
    throw new EngineError('ENGINE_AUTHENTICATION_FAILED', 'ElevenLabs credential is required.', {
      provider: 'elevenlabs', model,
    });
  }
}
