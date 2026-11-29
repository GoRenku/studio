import fs from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveStudioEventStorePath } from '../account-state/local-studio-event-log.js';
import { currentCoreHost, runWithCoreHost, type CoreHost } from '../core-host/core-host.js';
import {
  notifyStudioGenerationPreviews,
  notifyStudioProjectResourcesChanged,
  type StudioProjectResourcesChangedNotification,
} from './notification-client.js';
import {
  STUDIO_RUNTIME_STALE_AFTER_MS,
  claimStudioRuntimeDescriptor,
  resolveStudioRuntimeDescriptorPath,
} from './runtime-descriptor.js';
import { createStudioCoordinationService } from './service.js';

function cloudHost(): CoreHost {
  return { ...currentCoreHost(), edition: { kind: 'cloud', publicOrigin: 'https://cloud.renku.example' } };
}

describe('Studio notification client', () => {
  let homeDir: string;
  const servers: Array<{ close: () => Promise<void> }> = [];

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-core-notify-'));
  });

  afterEach(async () => {
    await Promise.all(servers.map((server) => server.close()));
    servers.length = 0;
  });

  it('returns notRunning when the Studio runtime descriptor is missing', async () => {
    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toEqual({ status: 'notRunning' });
  });

  it('returns notRunning when the Studio runtime descriptor is stale', async () => {
    const heartbeatAt = new Date('2026-06-11T10:00:00.000Z');
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
      now: heartbeatAt,
    });

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
        now: new Date(heartbeatAt.getTime() + STUDIO_RUNTIME_STALE_AFTER_MS + 1),
      })
    ).resolves.toEqual({ status: 'notRunning' });
  });

  it('returns notRunning when the Studio runtime descriptor process is gone', async () => {
    const descriptorPath = resolveStudioRuntimeDescriptorPath({ homeDir });
    const now = new Date();
    await fs.mkdir(path.dirname(descriptorPath), { recursive: true });
    await fs.writeFile(
      descriptorPath,
      JSON.stringify(
        {
          version: '0.1.0',
          serverInstanceId: 'studio_server_dead_process',
          pid: 0,
          host: '127.0.0.1',
          port: 5173,
          serverUrl: 'http://127.0.0.1:5173',
          startedAt: now.toISOString(),
          heartbeatAt: now.toISOString(),
          cliNotificationToken: 'notification-token-test',
        },
        null,
        2
      ),
      'utf8'
    );

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toEqual({ status: 'notRunning' });
  });

  it('returns notConfigured when a fresh legacy descriptor has no notification token', async () => {
    const descriptorPath = resolveStudioRuntimeDescriptorPath({ homeDir });
    await fs.mkdir(path.dirname(descriptorPath), { recursive: true });
    await fs.writeFile(
      descriptorPath,
      JSON.stringify(
        {
          version: '0.1.0',
          serverInstanceId: 'studio_server_legacy',
          pid: process.pid,
          host: '127.0.0.1',
          port: 5173,
          serverUrl: 'http://127.0.0.1:5173',
          startedAt: new Date().toISOString(),
          heartbeatAt: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf8'
    );

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toEqual({ status: 'notConfigured' });
  });

  it('posts project resource notifications to the running Studio server', async () => {
    const received: Array<{ headers: IncomingMessage['headers']; body: unknown }> = [];
    const server = await startNotificationServer(async (request) => {
      received.push({
        headers: request.headers,
        body: JSON.parse(await readRequestBody(request)),
      });
      return { status: 200, body: JSON.stringify({ event: { id: 'studio_event_test' } }) };
    });
    servers.push(server);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: server.port,
      serverUrl: server.url,
      cliNotificationToken: 'notification-token-test',
    });

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toEqual({ status: 'delivered' });

    expect(received).toEqual([
      {
        headers: expect.objectContaining({
          'x-renku-studio-notification-token': 'notification-token-test',
        }),
        body: notificationFixture(),
      },
    ]);
    await expect(
      fs.access(resolveStudioEventStorePath({ homeDir }))
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('posts one ordered array of ordinary generation Previews', async () => {
    const received: unknown[] = [];
    const server = await startNotificationServer(async (request) => {
      received.push(JSON.parse(await readRequestBody(request)));
      return { status: 200, body: JSON.stringify({ eventId: 'studio_event_test', delivery: 'delivered' }) };
    });
    servers.push(server);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: server.port,
      serverUrl: server.url,
      cliNotificationToken: 'notification-token-test',
    });
    const previews = [
      { spec: { title: 'First request' }, references: [] },
      { spec: { title: 'Second request' }, references: [] },
    ];

    await expect(notifyStudioGenerationPreviews({
      homeDir,
      notification: {
        projectRef: { name: 'constantinople', id: 'project_test0001', storageRoot: '/tmp/projects' },
        previews: previews as never,
        source: { kind: 'cli', command: 'generation preview show' },
      },
    })).resolves.toEqual({ status: 'delivered' });

    expect(received).toEqual([expect.objectContaining({ previews })]);
  });

  it.each([
    ['F5: passes on that the previews wait for a tab', { eventId: 'studio_event_test', delivery: 'waiting' }, { status: 'waiting' }],
    ['reports an answer that does not say where the previews went as failed', { eventId: 'studio_event_test' }, { status: 'deliveryFailed' }],
  ])('%s', async (_name, answer, expected) => {
    const server = await startNotificationServer(async () => ({ status: 200, body: JSON.stringify(answer) }));
    servers.push(server);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: server.port,
      serverUrl: server.url,
      cliNotificationToken: 'notification-token-test',
    });

    await expect(notifyStudioGenerationPreviews({
      homeDir,
      notification: {
        projectRef: { name: 'constantinople', id: 'project_test0001', storageRoot: '/tmp/projects' },
        previews: [{ references: [] }] as never,
        source: { kind: 'cli', command: 'generation preview show' },
      },
    })).resolves.toMatchObject(expected);
  });

  it('reports deliveryFailed for server rejection', async () => {
    const server = await startNotificationServer(async () => ({
      status: 403,
      body: JSON.stringify({ error: { code: 'STUDIO_SERVER022' } }),
    }));
    servers.push(server);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: server.port,
      serverUrl: server.url,
      cliNotificationToken: 'notification-token-test',
    });

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toMatchObject({
      status: 'deliveryFailed',
      serverUrl: server.url,
      detail: expect.stringContaining('HTTP 403'),
    });
  });

  it('reports deliveryFailed for network failures to a fresh runtime descriptor', async () => {
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 1,
      serverUrl: 'http://127.0.0.1:1',
      cliNotificationToken: 'notification-token-test',
    });

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
      })
    ).resolves.toMatchObject({
      status: 'deliveryFailed',
      serverUrl: 'http://127.0.0.1:1',
    });
  });

  it('reports deliveryFailed when the Studio server accepts a request but never answers', async () => {
    const server = await startNotificationServer(
      async () => new Promise<never>(() => undefined)
    );
    servers.push(server);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: server.port,
      serverUrl: server.url,
      cliNotificationToken: 'notification-token-test',
    });

    await expect(
      notifyStudioProjectResourcesChanged({
        homeDir,
        notification: notificationFixture(),
        requestTimeoutMs: 20,
      })
    ).resolves.toEqual({
      status: 'deliveryFailed',
      serverUrl: server.url,
      detail: 'Studio notification request timed out after 20ms.',
    });
  });

  it('G4: in Renku Cloud records the change and the preview request in the account\'s Studio events, with no Studio program to reach', async () => {
    const notification = notificationFixture();
    const preview = { kind: 'image', prompt: 'A stone harbor at dawn.' } as never;
    const answers = await runWithCoreHost(cloudHost(), async () => ({
      changed: await notifyStudioProjectResourcesChanged({ homeDir, notification }),
      previewed: await notifyStudioGenerationPreviews({ homeDir, notification: { projectRef: notification.projectRef, previews: [preview], source: notification.source } }),
    }));

    expect(answers).toEqual({ changed: { status: 'delivered' }, previewed: { status: 'waiting' } });
    const { events } = await createStudioCoordinationService({ homeDir }).readStudioEvents();
    expect(events.map((event) => event.type)).toEqual(['studio.projectResourcesChanged', 'studio.generationPreviewsRequested']);
    expect(events[0]).toMatchObject({ projectRef: notification.projectRef, resourceKeys: ['surface:story-arc'], operationId: 'studio_operation_test' });
  });
});

function notificationFixture(): StudioProjectResourcesChangedNotification {
  return {
    projectRef: {
      name: 'constantinople',
      id: 'project_test0001',
      storageRoot: '/tmp/renku',
    },
    resourceKeys: ['surface:story-arc'],
    source: { kind: 'cli', command: 'screenplay analyze write' },
    operationId: 'studio_operation_test',
  };
}

async function startNotificationServer(
  handler: (
    request: IncomingMessage
  ) => Promise<{ status: number; body: string }>
): Promise<{ url: string; port: number; close: () => Promise<void> }> {
  const server = createServer(async (request, response) => {
    const result = await handler(request);
    response.statusCode = result.status;
    response.setHeader('Content-Type', 'application/json');
    response.end(result.body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Unable to determine test server address.');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

async function readRequestBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}
