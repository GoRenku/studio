import {
  StructuredError,
  createDiagnosticError,
  createDiagnosticWarning,
} from '@gorenku/studio-diagnostics';
import {
  STUDIO_DEV_SERVER_HOST,
  STUDIO_DEV_SERVER_PORT,
  STUDIO_DEV_SERVER_URL,
  isStudioRuntimeDescriptorUsable,
  readStudioRuntimeDescriptor,
} from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../../cli.js';
import { openStudioBrowser } from './browser-launch.js';
import { createProviderAvailabilityReader } from '../../runtime-composition/provider-availability.js';
import { resolveStudioProductLayout } from '../../runtime-composition/studio-product-layout.js';

interface StudioStartCommandOptions {
  input: string[];
  noBrowser: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}

export async function runStudioStartCommand(
  options: StudioStartCommandOptions
): Promise<number> {
  if (options.input.length !== 1) {
    options.io.stderr.error('Usage: renku studio start [--no-browser]');
    return 1;
  }

  const existing = await readStudioRuntimeDescriptor({ homeDir: options.homeDir });
  if (existing && isStudioRuntimeDescriptorUsable(existing)) {
    options.io.stdout.log(`Renku Studio is already running at ${existing.serverUrl}`);
    if (!options.noBrowser) {
      await openBrowserWithWarning(existing.serverUrl, options.io);
    }
    return 0;
  }

  const layout = resolveStudioProductLayout();
  const { startMovieStudioServer } = await import('@gorenku/studio/server');
  let server: Awaited<ReturnType<typeof startMovieStudioServer>>;
  let requestShutdown: () => void = () => undefined;
  const shutdownRequested = new Promise<void>((resolve) => {
    requestShutdown = resolve;
  });
  try {
    server = await startMovieStudioServer({
      distPath: layout.webAssetFiles,
      edition: 'local',
      providerAvailability: createProviderAvailabilityReader({ homeDir: options.homeDir }),
      host: STUDIO_DEV_SERVER_HOST,
      port: STUDIO_DEV_SERVER_PORT,
      log: (message) => options.io.stdout.log(message),
      requestShutdown,
    });
  } catch (error) {
    if (isAddressInUseError(error)) {
      throw occupiedStudioPortError();
    }
    throw error;
  }
  if (!options.noBrowser) {
    await openBrowserWithWarning(server.url, options.io);
  }
  await waitForShutdownSignal(shutdownRequested);
  await server.stop();
  return 0;
}

async function openBrowserWithWarning(url: string, io: RenkuCliIo): Promise<void> {
  if (await openStudioBrowser(url)) {
    return;
  }
  const warning = createDiagnosticWarning(
    'CLI163',
    `Renku Studio is running, but the browser could not be opened. Open ${url} manually.`,
    { path: ['studio', 'start'], context: 'system browser launch' }
  );
  io.stderr.error(`[${warning.code}] WARNING: ${warning.message}`);
}

function waitForShutdownSignal(shutdownRequested: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      process.off('SIGINT', finish);
      process.off('SIGTERM', finish);
      resolve();
    };
    process.on('SIGINT', finish);
    process.on('SIGTERM', finish);
    void shutdownRequested.then(finish);
  });
}

function isAddressInUseError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}

function occupiedStudioPortError(): StructuredError {
  return new StructuredError({
    code: 'CLI162',
    message: `Port ${STUDIO_DEV_SERVER_PORT} is already in use by another process.`,
    issues: [
      createDiagnosticError(
        'CLI162',
        `Renku Studio could not bind ${STUDIO_DEV_SERVER_URL}.`,
        { path: ['studio', 'start'], context: 'local Studio server' },
        `Stop the process using port ${STUDIO_DEV_SERVER_PORT}, then retry.`
      ),
    ],
  });
}
