import type { ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import type { ProviderAvailabilityResource } from '@gorenku/studio-core/client';
import { Hono, type MiddlewareHandler } from 'hono';
import { projectErrorResponse } from '../errors.js';
import { createStudioApiTokenMiddleware } from '../http/studio-api-token.js';
import type { StudioRuntimeToken } from '../studio-runtime-token.js';

export interface CreateProviderAvailabilityRouteOptions {
  token?: StudioRuntimeToken;
  /** The edition's provider availability, composed where the Studio server starts. */
  providerAvailability: ProviderAvailabilityReader;
}

/** Which providers can generate here, and why, as the edition's reader answers. */
export function createProviderAvailabilityRoute(options: CreateProviderAvailabilityRouteOptions) {
  const requireToken: MiddlewareHandler = options.token
    ? createStudioApiTokenMiddleware(options.token)
    : async (_c, next) => {
        await next();
      };

  return new Hono().get('/', requireToken, async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      const resource: ProviderAvailabilityResource = { providers: await options.providerAvailability.read() };
      return c.json({ resource });
    } catch (error) {
      return projectErrorResponse(c, error);
    }
  });
}
