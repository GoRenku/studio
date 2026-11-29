import {
  initializeRenkuSetup,
  readRenkuSetup,
} from '@gorenku/studio-core/server';
import type {
  RenkuSetup,
  RenkuSetupInitializationReport,
} from '@gorenku/studio-core/client';
import { Hono, type MiddlewareHandler } from 'hono';
import { projectErrorResponse } from '../errors.js';
import { createStudioApiTokenMiddleware } from '../http/studio-api-token.js';
import type { StudioRuntimeToken } from '../studio-runtime-token.js';

export interface SetupRouteService {
  read(): Promise<RenkuSetup>;
  initialize(): Promise<RenkuSetupInitializationReport>;
}

export interface CreateSetupRouteOptions {
  token?: StudioRuntimeToken;
  homeDir?: string;
  service?: SetupRouteService;
}

function setupRouteService(options: CreateSetupRouteOptions): SetupRouteService {
  return options.service ?? {
    read: () => readRenkuSetup({ homeDir: options.homeDir }),
    initialize: () => initializeRenkuSetup({ homeDir: options.homeDir }),
  };
}

function setupRouteToken(options: CreateSetupRouteOptions): MiddlewareHandler {
  return options.token
    ? createStudioApiTokenMiddleware(options.token)
    : async (_c, next) => {
        await next();
      };
}

/** Whether this Renku is set up, which every edition answers. */
export function createSetupRoute(options: CreateSetupRouteOptions = {}) {
  const service = setupRouteService(options);
  return new Hono()
    .get('/', setupRouteToken(options), async (c) => {
      c.header('Cache-Control', 'no-store');
      try {
        return c.json({ setup: await service.read() });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
}

/** First-run setup on this computer, which picks the recommended Project Library folder. */
export function createSetupInitializationRoute(options: CreateSetupRouteOptions = {}) {
  const service = setupRouteService(options);
  return new Hono()
    .post('/', setupRouteToken(options), async (c) => {
      c.header('Cache-Control', 'no-store');
      try {
        return c.json({ report: await service.initialize() });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
}
