import { Hono } from 'hono';
import type { ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import health from './routes/health.js';
import { createStudioBootstrapRoute } from './routes/bootstrap.js';
import { createDefaultModelsRoute } from './routes/default-models.js';
import { createProjectsRoute } from './routes/projects.js';
import { createProviderAvailabilityRoute } from './routes/provider-availability.js';
import { createProviderCredentialsRoute } from './routes/provider-credentials.js';
import { createSampleFilmRoute } from './routes/sample-film.js';
import { createTelemetryRoute } from './routes/telemetry.js';
import { createSetupInitializationRoute, createSetupRoute } from './routes/setup.js';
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
  /**
   * Which Renku product this server runs in. The cloud edition leaves out the
   * routes that only make sense on the person's computer.
   */
  edition: StudioEdition;
  /** The edition's provider availability, composed where the server starts. */
  providerAvailability: ProviderAvailabilityReader;
  /** The runtime's providers, composed where the server starts; Studio never loads Engines. */
  providerCatalog: ProviderCatalog;
}

export function createStudioServerApp(options: CreateStudioServerAppOptions) {
  const token = options.token ?? createStudioRuntimeToken();
  const app = new Hono()
    .route('/studio-api/health', health)
    .route('/studio-api/bootstrap', createStudioBootstrapRoute(token, options.edition))
    .route(
      '/studio-api/setup',
      createSetupRoute({ token, homeDir: options.homeDir })
    )
    .route('/studio-api/projects', createProjectsRoute({ token, edition: options.edition, providerCatalog: options.providerCatalog }))
    .route(
      '/studio-api/sample-film',
      createSampleFilmRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/star-note',
      createStarNoteRoute({ token, homeDir: options.homeDir })
    )
    .route(
      '/studio-api/provider-availability',
      createProviderAvailabilityRoute({ token, providerAvailability: options.providerAvailability })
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
  return options.edition === 'local' ? withComputerRoutes(app, options, token) : app;
}

/**
 * The routes that only make sense on the person's computer: first-run setup,
 * which picks a Project Library folder here; updating and stopping this
 * Renku; the provider keys kept here; and the usage statistics switch. The
 * cloud edition sets each account up when it is first used, updates with each
 * deploy, keeps no keys and sends no usage statistics.
 */
function withComputerRoutes(app: Hono, options: CreateStudioServerAppOptions, token: StudioRuntimeToken): Hono {
  return app
    .route(
      '/studio-api/setup',
      createSetupInitializationRoute({ token, homeDir: options.homeDir })
    )
    .route('/studio-api/studio/update', createStudioUpdateRoute({ token }))
    .route(
      '/studio-api/studio/shutdown',
      createStudioShutdownRoute({
        cliNotificationToken: options.cliNotificationToken,
        requestShutdown: options.requestShutdown,
      })
    )
    .route(
      '/studio-api/provider-credentials',
      createProviderCredentialsRoute({ token, homeDir: options.homeDir, providerCatalog: options.providerCatalog })
    )
    .route(
      '/studio-api/telemetry',
      createTelemetryRoute({ token, homeDir: options.homeDir })
    );
}

export type StudioServerApp = ReturnType<typeof createStudioServerApp>;
