import { Hono } from 'hono';
import { getRequestListener } from '@hono/node-server';
import type { ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import type { Connect } from 'vite';
import health from './routes/health.js';
import { createStudioBootstrapRoute } from './routes/bootstrap.js';
import { createDefaultModelsRoute } from './routes/default-models.js';
import { createProjectsRoute } from './routes/projects.js';
import { createProviderAvailabilityRoute } from './routes/provider-availability.js';
import { createProviderCredentialsRoute } from './routes/provider-credentials.js';
import { createSampleFilmRoute } from './routes/sample-film.js';
import { createTelemetryRoute } from './routes/telemetry.js';
import { createSetupRoute } from './routes/setup.js';
import { createStarNoteRoute } from './routes/star-note.js';
import { createStudioEventsRoute } from './routes/studio-events.js';
import { createStudioShutdownRoute } from './routes/studio-shutdown.js';
import { createStudioUpdateRoute } from './routes/studio-update.js';
import type { StudioEdition } from './studio-edition.js';
import { createStudioRuntimeToken, type StudioRuntimeToken } from './studio-runtime-token.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

export interface CreateStudioServerAppOptions {
  token?: StudioRuntimeToken;
  cliNotificationToken?: string;
  serverInstanceId?: string;
  homeDir?: string;
  requestShutdown?: () => void;
  /** The product server always passes this; the Vite dev middleware and tests run the local edition. */
  edition?: StudioEdition;
  /** The edition's provider availability, composed where the server starts. */
  providerAvailability: ProviderAvailabilityReader;
  /** The runtime's providers, composed where the server starts; Studio never loads Engines. */
  providerCatalog: ProviderCatalog;
}

export function createStudioServerApp(options: CreateStudioServerAppOptions) {
  const token = options.token ?? createStudioRuntimeToken();
  return new Hono()
    .route('/studio-api/health', health)
    .route(
      '/studio-api/studio/shutdown',
      createStudioShutdownRoute({
        cliNotificationToken: options.cliNotificationToken,
        requestShutdown: options.requestShutdown,
      })
    )
    .route('/studio-api/bootstrap', createStudioBootstrapRoute(token, options.edition ?? 'local'))
    .route('/studio-api/studio/update', createStudioUpdateRoute({ token }))
    .route(
      '/studio-api/setup',
      createSetupRoute({ token, homeDir: options.homeDir })
    )
    .route('/studio-api/projects', createProjectsRoute({ token, providerCatalog: options.providerCatalog }))
    .route(
      '/studio-api/sample-film',
      createSampleFilmRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/star-note',
      createStarNoteRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/provider-credentials',
      createProviderCredentialsRoute({ token, homeDir: options.homeDir, providerCatalog: options.providerCatalog })
    )
    .route(
      '/studio-api/provider-availability',
      createProviderAvailabilityRoute({ token, providerAvailability: options.providerAvailability })
    )
    .route(
      '/studio-api/telemetry',
      createTelemetryRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/default-models',
      createDefaultModelsRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/studio/events',
      createStudioEventsRoute({
        token,
        cliNotificationToken: options.cliNotificationToken,
        serverInstanceId: options.serverInstanceId,
      })
    );
}

export type StudioServerApp = ReturnType<typeof createStudioServerApp>;

export function createStudioApiMiddleware(
  options: CreateStudioServerAppOptions
): Connect.NextHandleFunction {
  const listener = getRequestListener(createStudioServerApp(options).fetch);
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/studio-api')) {
      next();
      return;
    }
    await listener(req, res);
  };
}
