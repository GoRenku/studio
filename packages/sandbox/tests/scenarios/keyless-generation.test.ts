import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimStudioRuntimeDescriptor } from '@gorenku/studio-core/server';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type AgentClientName, type CloudAgent } from './harness/cloud-agent.js';
import { startFakeProviderMcp, type FakeProviderMcp } from './harness/fake-provider-mcp.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { readJsonBody, sendJson, startLoopbackServer, type LoopbackServer } from './harness/loopback-server.js';
import { createLocalTwin, type LocalTwin, type RenkuCommandStep } from './harness/parity.js';

// Renku Cloud holds no provider keys, and neither does this person's Renku home.
const REVIEW = 'tmp/operations/media-generation/harbor-still.json';
const REVIEW_DOCUMENT = JSON.stringify({
  provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A stone harbor at dawn',
  request: { prompt: 'A stone harbor at dawn', image_size: 'landscape', num_images: 2 },
});
const STUDIO_TOKEN = 'scenario-studio-token';

interface StudioStandIn {
  server: LoopbackServer;
  previews: { documentPath: string }[];
}

describe('F. Generation without provider keys', () => {
  let project: ScenarioProject;
  let provider: FakeProviderMcp;
  let studio: StudioStandIn;
  let agent: CloudAgent;

  beforeAll(async () => {
    project = await createSmallProject();
    provider = await startFakeProviderMcp();
    studio = await startStudioStandIn(project);
    agent = await connectCloudAgentInCloud(project, 'claude-code');
  });

  afterAll(async () => {
    await agent?.close();
    await studio?.server.close();
    await provider?.close();
    await project?.close();
  });

  it('F3: a request validates in the sandbox with no key, with the same answer as the local renku program', async () => {
    const twin = await createLocalTwin(project);
    const steps: RenkuCommandStep[] = [{ args: ['generation', 'validate', '--file', REVIEW, '--json'], files: { [REVIEW]: REVIEW_DOCUMENT } }];

    const [cloud] = await runInCloud(agent, steps);
    const [local] = await twin.run(steps);

    expect(cloud).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(JSON.parse(cloud!.stdout!)).toMatchObject({ valid: true, provider: 'acme', model: 'image-basic' });
    expect(cloud!.stdout).toBe(local!.stdout);
  });

  it("F2: a schema read with the provider MCP's schema tool is recorded with no key, then schema show and validation use it", async () => {
    const { inputSchema } = await provider.call<{ inputSchema: Record<string, unknown> & { properties: Record<string, unknown> } }>('schema', { model: 'video-basic' });
    // The provider's current schema, as its MCP server gives it: here, only short clips.
    const current = { ...inputSchema, properties: { ...inputSchema.properties, duration: { type: 'integer', enum: [4], default: 4 } } };
    const schemaFile = 'tmp/provider-schemas/acme-video-basic.json';
    const clip = 'tmp/operations/media-generation/harbor-clip.json';

    const results = await runInCloud(agent, [
      { args: ['generation', 'schema', 'record', '--provider', 'acme', '--model', 'video-basic', '--file', schemaFile, '--json'], files: { [schemaFile]: JSON.stringify(current) } },
      { args: ['generation', 'schema', 'show', '--provider', 'acme', '--model', 'video-basic', '--json'] },
      { args: ['generation', 'validate', '--file', clip, '--json'], files: { [clip]: JSON.stringify({ provider: 'acme', model: 'video-basic', mediaKind: 'video', prompt: 'Waves', request: { prompt: 'Waves', duration: 8 } }) } },
    ], 'continue');

    expect(results.map((result) => result.exitCode)).toEqual([0, 0, 1]);
    expect(JSON.parse(results[1]!.stdout!)).toEqual(current);
    expect(JSON.parse(results[2]!.stderr!)).toMatchObject({ error: { code: 'ENGINE_REQUEST_INVALID' } });
  });

  it("F4: a price read with the provider MCP's price tool is saved with no key, and the estimate shows it", async () => {
    const { price } = await provider.call<{ price: Record<string, unknown> }>('price', { model: 'image-basic' });
    const priceFile = 'tmp/provider-prices/acme-image-basic.json';

    const [recorded, shown, estimated] = await runInCloud(agent, [
      { args: ['generation', 'price', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', priceFile, '--json'], files: { [priceFile]: JSON.stringify(price) } },
      { args: ['generation', 'price', 'show', '--provider', 'acme', '--model', 'image-basic', '--json'] },
      { args: ['generation', 'estimate', '--file', REVIEW, '--json'], files: { [REVIEW]: REVIEW_DOCUMENT } },
    ]);

    expect(JSON.parse(recorded!.stdout!)).toMatchObject({ provider: 'acme', model: 'image-basic', recorded: { price: { source: { kind: 'recorded' } } } });
    expect(JSON.parse(shown!.stdout!)).toMatchObject({ price: { price: { source: { kind: 'recorded' } } } });
    expect(JSON.parse(estimated!.stdout!)).toMatchObject({ state: 'computed', amountUsd: 0.04 });
  });

  it('L1: a price the agent found in the provider documentation is saved with no key, and the estimate uses it', async () => {
    const researched = {
      currency: 'USD',
      components: [{ unit: 'image', unitPriceUsd: 0.03, quantity: { kind: 'field', pointer: '/num_images', default: 1 } }],
      source: { kind: 'recorded', url: 'https://acme.invalid/docs/pricing', observedAt: '2026-11-12T00:00:00.000Z' },
      notes: ['From the provider pricing page.'],
    };
    const priceFile = 'tmp/provider-prices/acme-image-basic-researched.json';

    const [, estimated] = await runInCloud(agent, [
      { args: ['generation', 'price', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', priceFile, '--json'], files: { [priceFile]: JSON.stringify(researched) } },
      { args: ['generation', 'estimate', '--file', REVIEW, '--json'], files: { [REVIEW]: REVIEW_DOCUMENT } },
    ]);

    expect(JSON.parse(estimated!.stdout!)).toMatchObject({ state: 'computed', amountUsd: 0.06, sourceUrl: 'https://acme.invalid/docs/pricing' });
  });

  it('F1: in the cloud a provider the AI app reaches is offered without a key, and Codex built-in only to Codex; locally a provider needs a saved key', async () => {
    const twin = await createLocalTwin(project);
    const list = 'tmp/default-models.json';
    const steps: RenkuCommandStep[] = [{
      args: ['generation', 'route', 'options', '--project', project.projectName, '--purpose', 'project.cover', '--type', 'image', '--file', list, '--json'],
      files: { [list]: JSON.stringify(defaultModelList()) },
    }];
    const codex = await connectCloudAgentInCloud(project, 'codex-mcp-client');

    try {
      const [claude] = await runInCloud(agent, steps);
      const [codexOptions] = await runInCloud(codex, steps);
      const [local] = await twin.run(steps);

      expect(claude).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      expect(JSON.parse(claude!.stdout!)).toMatchObject({
        generationType: 'image',
        providers: [{ provider: 'acme', label: 'Acme', available: true, reason: 'through-ai-app', models: [{ key: 'acme-still' }] }],
        // The Project's saved image provider is Codex built-in, which Claude Code cannot use; Renku picks no other provider itself.
        preselected: null,
      });
      expect(JSON.parse(claude!.stdout!).providers).toHaveLength(1);
      expect(JSON.parse(codexOptions!.stdout!)).toMatchObject({
        generationType: 'image',
        providers: [
          { provider: 'acme', label: 'Acme', available: true, reason: 'through-ai-app' },
          { provider: 'codex', available: true, reason: 'built-in' },
        ],
      });
      expect(local).toMatchObject({ exitCode: 0 });
      expect(JSON.parse(local!.stdout)).toMatchObject({
        generationType: 'image',
        providers: [{ provider: 'acme', available: false, reason: 'key-missing' }, { provider: 'codex', available: true, reason: 'built-in' }],
      });
    } finally {
      await codex.close();
    }
  });

  it('F5: prepare runs with no key and hands the request to Studio Preview, then Codex opens the review panel for it', async () => {
    const [prepared] = await runInCloud(agent, [{ args: ['generation', 'prepare', '--file', REVIEW, '--json'], files: { [REVIEW]: REVIEW_DOCUMENT } }]);

    expect(prepared).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    const answer = JSON.parse(prepared!.stdout!) as { requestSha256: string };
    expect(answer).toMatchObject({ valid: true, estimate: { state: 'computed' }, studio: { delivery: 'delivered' } });
    expect(studio.previews.at(-1)).toMatchObject({ documentPath: REVIEW });

    const codex = await connectCloudAgentInCloud(project, 'codex-mcp-client');
    try {
      const opened = await codex.call<{ review: { phase: string; requests: { requestSha256: string; preview: { model: string } }[] } }>('generation.review', {
        project: project.projectName,
        generationType: 'image',
        requests: [{
          reviewFile: REVIEW,
          expectedRequestSha256: answer.requestSha256,
          routes: [{ provider: 'acme', providerLabel: 'Acme', model: 'image-basic', label: 'Acme image', mediaKind: 'image' }],
          controls: { groups: [{ label: 'Image', fields: [{ key: '/image_size', label: 'Size', kind: 'enum', required: true, initialValue: 'landscape', options: [{ label: 'Landscape', value: 'landscape' }, { label: 'Square', value: 'square' }] }] }] },
        }],
      });
      expect(opened.review).toMatchObject({ phase: 'ready', requests: [{ requestSha256: answer.requestSha256, preview: { model: 'image-basic' } }] });
    } finally {
      await codex.close();
    }
  });
});

/** Runs one batch through renku_command in the cloud edition, the way the sandbox starts every renku command. */
async function runInCloud(agent: CloudAgent, commands: RenkuCommandStep[], onFailure: 'stop' | 'continue' = 'stop'): Promise<CommandResult[]> {
  const report = await inCloudEdition(() => agent.call<CommandBatchReport>('renku_command', { commands, onFailure }));
  if (report.status !== 'completed') {
    throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
  }
  return report.results;
}

function connectCloudAgentInCloud(project: ScenarioProject, clientName: AgentClientName): Promise<CloudAgent> {
  return inCloudEdition(() => connectCloudAgent({ homeDir: project.homeDir, clientName }));
}

/**
 * The sandbox sets RENKU_EDITION=cloud for every process it starts. Local
 * twins run in this same test process, so the variable is set only while the
 * cloud side runs.
 */
async function inCloudEdition<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.RENKU_EDITION;
  process.env.RENKU_EDITION = 'cloud';
  try {
    return await run();
  } finally {
    if (previous === undefined) {
      delete process.env.RENKU_EDITION;
    } else {
      process.env.RENKU_EDITION = previous;
    }
  }
}

/** Stands in for the person's Studio server with a tab open: it shows generation previews from the renku program and keeps them. */
async function startStudioStandIn(project: ScenarioProject): Promise<StudioStandIn> {
  const previews: { documentPath: string }[] = [];
  const server = await startLoopbackServer(async (request, response, url) => {
    if (request.method !== 'POST' || url.pathname !== '/studio-api/studio/events/generation-previews' || request.headers['x-renku-studio-notification-token'] !== STUDIO_TOKEN) {
      sendJson(response, 404, { error: { code: 'TEST_STUDIO_ROUTE', message: 'Not a preview delivery.' } });
      return;
    }
    const notification = await readJsonBody<{ previews: { documentPath: string }[] }>(request);
    previews.push(...notification.previews);
    sendJson(response, 200, { delivery: 'delivered' });
  });
  const { port } = new URL(server.origin);
  await claimStudioRuntimeDescriptor({ homeDir: project.homeDir, host: '127.0.0.1', port: Number(port), serverUrl: server.origin, cliNotificationToken: STUDIO_TOKEN });
  return { server, previews };
}

/** A Skill's Default Model List naming one fictional provider route and the host's built-in images. */
function defaultModelList() {
  const detail = { lowest: { image_size: 'square' }, mid: { image_size: 'landscape' }, highest: { image_size: 'portrait' } };
  return {
    formatVersion: 2,
    generationTypes: {
      image: [
        { model: 'acme-still', name: 'Acme Still', providers: [{ provider: 'acme', route: 'image-basic', detail }], recommendedFor: ['acme'] },
        { model: 'host-image', name: 'Host Image', providers: [{ provider: 'codex', route: 'host-image', detail }], recommendedFor: ['codex'] },
      ],
      imageEdit: [],
      video: [],
      audio: [],
    },
  };
}
