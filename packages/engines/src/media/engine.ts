import type {
  MediaEngine,
  MediaProvider,
  ProviderCatalogContext,
  ProviderRequest,
} from './contracts.js';
import { EngineError } from '../shared/errors.js';
import { estimateRouteCost } from '../pricing/estimate.js';
import { readRoutePrice, recordRoutePrice } from '../pricing/price-cache.js';
import { findLocalMediaFiles } from './local-files.js';
import { readRecordedInputSchema, readRouteInputSchema, recordInputSchema } from './recorded-input-schemas.js';
import { applyReviewPrompt } from './review-prompt.js';

export function createMediaEngine(providers: Iterable<MediaProvider>): MediaEngine {
  const registry = new Map<string, MediaProvider>();
  for (const provider of providers) {
    if (registry.has(provider.id)) {
      throw new EngineError(
        'ENGINE_REQUEST_INVALID',
        `Media provider id "${provider.id}" is registered more than once.`,
        { provider: provider.id },
      );
    }
    registry.set(provider.id, provider);
  }

  return {
    providerIds: Object.freeze([...registry.keys()]),
    describeProvider(providerId) {
      const { id, label, cloudGeneration } = requireProvider(registry, providerId);
      return { id, label, cloudGeneration };
    },
    readInputSchema(providerId, model, context) {
      return readProviderInputSchema(requireProvider(registry, providerId, model), model, context);
    },
    recordInputSchema(providerId, model, schema, context) {
      requireProvider(registry, providerId, model);
      return recordInputSchema({ provider: providerId, model, schema, context });
    },
    readRecordedInputSchema(providerId, model, context) {
      requireProvider(registry, providerId, model);
      return readRecordedInputSchema({ provider: providerId, model, context });
    },
    validate(providerId, request, context) {
      const provider = requireProvider(registry, providerId, request.model);
      return reviewedRequest(provider, request, context).then((reviewed) => provider.validate(reviewed, context));
    },
    buildNativeRequest(providerId, request, context) {
      const provider = requireProvider(registry, providerId, request.model);
      const build = provider.buildNativeRequest?.bind(provider);
      if (!build) {
        throw new EngineError(
          'ENGINE_NATIVE_REQUEST_UNSUPPORTED',
          `Provider "${providerId}" has no native request another app can send.`,
          { provider: providerId, model: request.model },
        );
      }
      return reviewedRequest(provider, request, context).then(async (reviewed) => {
        if (findLocalMediaFiles(reviewed.input).length > 0) {
          throw new EngineError(
            'ENGINE_LOCAL_MEDIA_INVALID',
            'A native request needs links in place of local media markers.',
            { provider: providerId, model: request.model },
          );
        }
        await provider.validate(reviewed, context);
        return build(reviewed);
      });
    },
    execute(providerId, request, context) {
      const provider = requireProvider(registry, providerId, request.model);
      return reviewedRequest(provider, request, context).then((reviewed) => provider.execute(reviewed, context));
    },
    recover(providerId, request, context) {
      const provider = requireProvider(registry, providerId, request.model);
      if (!provider.recover) {
        throw new EngineError(
          'ENGINE_RECOVERY_UNSUPPORTED',
          `Provider "${providerId}" does not support recovery.`,
          { provider: providerId, model: request.model, requestId: request.requestId },
        );
      }
      return provider.recover(request, context);
    },
    estimateCost(providerId, request, context) {
      const provider = requireProvider(registry, providerId, request.model);
      return reviewedRequest(provider, request, context).then((reviewed) => estimateRouteCost({
        provider,
        model: request.model,
        request: reviewed.input,
        context,
      }));
    },
    estimateRouteDefaultsCost(providerId, model, context, fields) {
      return estimateRouteCost({ provider: requireProvider(registry, providerId, model), model, fields, context });
    },
    readRoutePrice(providerId, model, context) {
      return readRoutePrice({ provider: requireProvider(registry, providerId, model), model, context });
    },
    recordRoutePrice(providerId, model, price, context) {
      requireProvider(registry, providerId, model);
      return recordRoutePrice({ provider: providerId, model, price, context });
    },
  } satisfies MediaEngine;
}

function readProviderInputSchema(provider: MediaProvider, model: string, context: ProviderCatalogContext) {
  return readRouteInputSchema({
    provider: provider.id,
    model,
    context,
    readCatalogSchema: async () => {
      if (!provider.readInputSchema) {
        throw new EngineError(
          'ENGINE_INPUT_SCHEMA_UNAVAILABLE',
          `Provider "${provider.id}" does not expose a live input schema.`,
          { provider: provider.id, model },
        );
      }
      return provider.readInputSchema(model, context);
    },
  });
}

/** The request a provider receives: the review's prompt in the route's prompt field, and no top-level prompt. */
function reviewedRequest(provider: MediaProvider, request: ProviderRequest, context: ProviderCatalogContext) {
  return applyReviewPrompt({
    provider,
    request,
    readInputSchema: () => readProviderInputSchema(provider, request.model, context),
  });
}

function requireProvider(
  registry: ReadonlyMap<string, MediaProvider>,
  providerId: string,
  model?: string,
): MediaProvider {
  const provider = registry.get(providerId);
  if (!provider) {
    throw new EngineError(
      'ENGINE_PROVIDER_UNSUPPORTED',
      `Media provider "${providerId}" is not registered.`,
      { provider: providerId, model },
    );
  }
  return provider;
}
