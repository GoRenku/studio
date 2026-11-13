import type {
  JsonValue,
  MediaProvider,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import { readRouteInputSchema } from '../../media/recorded-input-schemas.js';
import { EngineError } from '../../shared/errors.js';
import { validateJsonSchema } from '../../shared/json-schema-validation.js';
import { embedLocalMedia, replaceLocalMediaWithValidationValues } from './local-media.js';
import {
  comfyRouterCatalogKey,
  loadComfyRouterModelMetadata,
  type ComfyRouterModelMetadata,
} from './metadata.js';
import { saveComfyRouterOutputs } from './outputs.js';
import { quoteComfyRouterCost } from './pricing.js';
import {
  readComfyRouterResult,
  submitComfyRouterRequest,
  waitForComfyRouterRequest,
} from './requests.js';
import type { ProviderDescriptor } from '../../provider-catalog/contracts.js';

export const COMFY_ROUTER_PROVIDER: ProviderDescriptor = {
  id: 'comfy-router',
  label: 'Comfy Router',
  environmentVariable: 'COMFY_API_KEY',
  mediaKinds: ['image', 'video', 'audio'],
  temporaryMediaHosts: [],
};

export function createComfyRouterMediaProvider(): MediaProvider {
  return {
    id: COMFY_ROUTER_PROVIDER.id,
    label: COMFY_ROUTER_PROVIDER.label,
    cloudGeneration: 'unavailable',
    async quoteCost(model, request, context) {
      return quoteComfyRouterCost(model, request, context);
    },
    async readInputSchema(model, context) {
      return (await loadComfyRouterModelMetadata(model, context, comfyRouterCatalogKey(model, 'schema', context))).inputSchema;
    },
    async validate(request, context) {
      const schema = await readRouteInputSchema({
        provider: 'comfy-router',
        model: request.model,
        context,
        readCatalogSchema: async () => (await loadComfyRouterModelMetadata(request.model, context, comfyRouterCatalogKey(request.model, 'schema', context))).inputSchema,
      });
      await validateComfyRouterRequest(request, schema);
    },
    async execute(request, context) {
      requireCredential(request.model, context);
      const metadata = await loadComfyRouterModelMetadata(request.model, context, context.credential);
      const schema = await readRouteInputSchema({
        provider: 'comfy-router',
        model: request.model,
        context,
        readCatalogSchema: async () => metadata.inputSchema,
      });
      await validateComfyRouterRequest(request, schema);
      const body = await embedLocalMedia({
        value: request.input,
        schema,
        model: request.model,
      });
      validateJsonSchema({
        provider: 'comfy-router',
        model: request.model,
        schema,
        value: body,
      });
      const requestId = await submitComfyRouterRequest({ metadata, body, context });
      return collectComfyRouterRequest({ metadata, requestId, context, recovery: false });
    },
    async recover(request, context) {
      requireCredential(request.model, context);
      const metadata = await loadComfyRouterModelMetadata(request.model, context, context.credential);
      return collectComfyRouterRequest({ metadata, requestId: request.requestId, context, recovery: true });
    },
  };
}

async function validateComfyRouterRequest(
  request: ProviderRequest,
  schema: JsonValue,
): Promise<void> {
  validateJsonSchema({
    provider: 'comfy-router',
    model: request.model,
    schema,
    value: await replaceLocalMediaWithValidationValues({ value: request.input, schema }),
  });
}

async function collectComfyRouterRequest(input: {
  metadata: ComfyRouterModelMetadata;
  requestId: string;
  context: ProviderExecutionContext;
  recovery: boolean;
}): Promise<ProviderExecutionResult> {
  await waitForComfyRouterRequest(input);
  const result = await readComfyRouterResult(input);
  const artifacts = await saveComfyRouterOutputs({ ...input, result });
  return {
    provider: 'comfy-router',
    model: input.metadata.modelId,
    requestId: input.requestId,
    artifacts,
    receipt: {
      requestId: input.requestId,
      status: 'completed',
      mediaType: input.metadata.outputKind,
    },
  };
}

function requireCredential(model: string, context: ProviderExecutionContext): void {
  if (!context.credential) {
    throw new EngineError(
      'ENGINE_AUTHENTICATION_FAILED',
      'Comfy Router credential is required.',
      { provider: 'comfy-router', model },
    );
  }
}
