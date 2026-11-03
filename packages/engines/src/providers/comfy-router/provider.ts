import type {
  MediaProvider,
  ProviderContext,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import { EngineError } from '../../shared/errors.js';
import { validateJsonSchema } from '../../shared/json-schema-validation.js';
import { embedLocalMedia, replaceLocalMediaWithValidationValues } from './local-media.js';
import {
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

export function createComfyRouterMediaProvider(): MediaProvider {
  return {
    id: 'comfy-router',
    async quoteCost(model, request, context) {
      requireCredential(model, context);
      return quoteComfyRouterCost(model, request, context);
    },
    async readInputSchema(model, context) {
      requireCredential(model, context);
      return (await loadComfyRouterModelMetadata(model, context)).inputSchema;
    },
    async validate(request, context) {
      requireCredential(request.model, context);
      await validateComfyRouterRequest(request, context);
    },
    async execute(request, context) {
      requireCredential(request.model, context);
      const metadata = await validateComfyRouterRequest(request, context);
      const body = await embedLocalMedia({
        value: request.input,
        schema: metadata.inputSchema,
        model: request.model,
      });
      validateJsonSchema({
        provider: 'comfy-router',
        model: request.model,
        schema: metadata.inputSchema,
        value: body,
      });
      const requestId = await submitComfyRouterRequest({ metadata, body, context });
      return collectComfyRouterRequest({ metadata, requestId, context, recovery: false });
    },
    async recover(request, context) {
      requireCredential(request.model, context);
      const metadata = await loadComfyRouterModelMetadata(request.model, context);
      return collectComfyRouterRequest({ metadata, requestId: request.requestId, context, recovery: true });
    },
  };
}

async function validateComfyRouterRequest(
  request: ProviderRequest,
  context: ProviderContext,
): Promise<ComfyRouterModelMetadata> {
  const metadata = await loadComfyRouterModelMetadata(request.model, context);
  validateJsonSchema({
    provider: 'comfy-router',
    model: request.model,
    schema: metadata.inputSchema,
    value: await replaceLocalMediaWithValidationValues({ value: request.input, schema: metadata.inputSchema }),
  });
  return metadata;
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

function requireCredential(model: string, context: ProviderContext): void {
  if (!context.credential) {
    throw new EngineError(
      'ENGINE_AUTHENTICATION_FAILED',
      'Comfy Router credential is required.',
      { provider: 'comfy-router', model },
    );
  }
}
