import type { JsonValue, ProviderCatalogContext } from '../../media/contracts.js';
import type { CostQuote } from '../../pricing/contracts.js';
import { postProviderQuote, readQuotedAmount } from '../../pricing/provider-quote.js';
import { EngineError } from '../../shared/errors.js';
import { isJsonObject } from '../../shared/json-object.js';
import { replaceLocalMediaWithValidationValues } from './local-media.js';
import { comfyRouterCatalogKey, loadComfyRouterModelMetadata } from './metadata.js';

/**
 * Router's estimate route prices one exact native request from the rate card
 * the run is billed against. A ranged estimate is quoted at its high end; an
 * unknown one has no figure.
 */
export async function quoteComfyRouterCost(
  model: string,
  request: JsonValue,
  context: ProviderCatalogContext,
): Promise<CostQuote> {
  const apiKey = comfyRouterCatalogKey(model, 'price', context);
  const metadata = await loadComfyRouterModelMetadata(model, context, apiKey);
  const url = `${metadata.modelUrl}/estimate`;
  const body = await postProviderQuote({
    provider: 'comfy-router',
    model,
    url,
    headers: { 'X-API-Key': apiKey },
    body: await replaceLocalMediaWithValidationValues({ value: request, schema: metadata.inputSchema }),
    context,
  });
  const owner = { provider: 'comfy-router', model };
  const source = isJsonObject(body) ? body.source : undefined;
  if (!isJsonObject(body) || (source !== 'exact' && source !== 'free' && source !== 'estimated')) {
    const reason = isJsonObject(body) && typeof body.reason === 'string' ? body.reason : 'not_quotable';
    throw new EngineError('ENGINE_PRICE_INVALID', `Comfy Router cannot quote this request (${reason}).`, owner);
  }
  const amount = source === 'estimated' ? body.max_amount : body.amount;
  return { amountUsd: readQuotedAmount(amount, owner), sourceUrl: url };
}
