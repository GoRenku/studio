import type { ProviderAvailabilityResource } from '@gorenku/studio-core/client';
import { readStudioApiToken, studioApiFetch } from './studio-api-fetch';
import { readStudioApiError } from './studio-api-errors';

interface ProviderAvailabilityApiResponse {
  resource?: ProviderAvailabilityResource;
}

/** Which providers can generate here, and why: a saved key locally, or the person's AI app in Renku Cloud. */
export async function readProviderAvailability(): Promise<ProviderAvailabilityResource> {
  const response = await studioApiFetch('/studio-api/provider-availability', {
    cache: 'no-store',
    headers: {
      'X-Renku-Studio-Token': readStudioApiToken(),
    },
  });
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
  const body = (await response.json()) as ProviderAvailabilityApiResponse;
  if (!body.resource) {
    throw new Error('Renku Studio API returned no provider availability resource.');
  }
  return body.resource;
}
