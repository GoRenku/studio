import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProviderAvailability } from '@gorenku/studio-core/client';
import { describe, expect, it } from 'vitest';
import { createStudioRuntimeToken } from '../studio-runtime-token.js';
import { createProviderAvailabilityRoute } from './provider-availability.js';

// Fictional providers: Studio shows whatever the edition's reader answers.
const cloudProviders: ProviderAvailability[] = [
  { provider: 'acme-mcp', label: 'Acme MCP', mediaKinds: ['image', 'video'], available: true, reason: 'through-ai-app' },
  { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['audio'], available: false, reason: 'not-in-cloud' },
];

describe('provider availability Hono route', () => {
  it('protects reads with the Studio runtime token', async () => {
    const app = createProviderAvailabilityRoute({ token: createStudioRuntimeToken(), providerAvailability: { read: async () => cloudProviders } });

    expect((await app.request('/')).status).toBe(403);
  });

  it('J3: answers the edition reader\'s providers with their reasons, uncached', async () => {
    const app = createProviderAvailabilityRoute({ providerAvailability: { read: async () => cloudProviders } });

    const response = await app.request('/');

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ resource: { providers: cloudProviders } });
  });

  it('reports a reader failure as a structured error', async () => {
    const app = createProviderAvailabilityRoute({
      providerAvailability: { read: async () => { throw new StructuredError({ code: 'PROVIDER_AVAILABILITY_READ_FAILED', message: 'The provider catalog could not be read.' }); } },
    });

    const response = await app.request('/');

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await response.json()).toMatchObject({ error: { code: 'PROVIDER_AVAILABILITY_READ_FAILED' } });
  });
});
