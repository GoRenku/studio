import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { createMediaEngine, createMediaProviders } from '@gorenku/studio-engines';
import { createProviderTestContext, isPaidProviderTestEnabled } from './provider-test-context.js';

const describeIf = isPaidProviderTestEnabled('RUN_COMFY_ROUTER_TEST') ? describe : describe.skip;
const MODEL = 'openai/gpt-image-2';
const REFERENCE_IMAGE = fileURLToPath(new URL('./fixtures/pika-first-frame.png', import.meta.url));

describeIf('Comfy Router paid provider smoke test', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterAll(async () => {
    await Promise.all(cleanups.map((cleanup) => cleanup()));
  });

  it('uses the live schema, queue, and estimate to generate and download one inexpensive image', async () => {
    const test = await createProviderTestContext('comfy-router');
    cleanups.push(test.cleanup);
    const engine = createMediaEngine([createMediaProviders().find((provider) => provider.id === 'comfy-router')!]);
    const request = {
      model: MODEL,
      input: {
        prompt: 'A single small blue circle on a plain white background.',
        n: 1,
        quality: 'low',
        size: '1024x1024',
      },
    } as const;
    const reviewedRequest = structuredClone(request);

    const schema = await engine.readInputSchema('comfy-router', request.model, test.context);
    expect(schema).toMatchObject({ components: expect.any(Object) });
    await engine.validate('comfy-router', request, test.context);
    // The estimate route is free; a rollout refusal still resolves to an estimate state.
    await expect(engine.estimateCost('comfy-router', request, test.context))
      .resolves.toMatchObject({ state: expect.any(String) });
    const result = await engine.execute('comfy-router', request, test.context);

    expect(request).toEqual(reviewedRequest);
    await expectOneImage(result, test.context.credential);
  });

  it('sends a local reference image inline and downloads the edited image', async () => {
    const test = await createProviderTestContext('comfy-router');
    cleanups.push(test.cleanup);
    const engine = createMediaEngine([createMediaProviders().find((provider) => provider.id === 'comfy-router')!]);
    const request = {
      model: MODEL,
      input: {
        prompt: 'Turn this frame into a simple pencil sketch.',
        image: { $file: REFERENCE_IMAGE, mimeType: 'image/png', reviewLabel: 'Reference frame' },
        n: 1,
        quality: 'low',
        size: '1024x1024',
      },
    };

    await engine.validate('comfy-router', request, test.context);
    const result = await engine.execute('comfy-router', request, test.context);

    await expectOneImage(result, test.context.credential);
    expect(JSON.stringify(result)).not.toContain('base64');
  });
});

async function expectOneImage(
  result: Awaited<ReturnType<ReturnType<typeof createMediaEngine>['execute']>>,
  credential: string,
): Promise<void> {
  expect(result).toMatchObject({
    provider: 'comfy-router',
    model: MODEL,
    requestId: expect.any(String),
    artifacts: [{
      mimeType: expect.stringMatching(/^image\//),
      byteLength: expect.any(Number),
    }],
    receipt: {
      requestId: expect.any(String),
      status: 'completed',
      mediaType: 'image',
    },
  });
  expect(result.artifacts).toHaveLength(1);
  expect(result.artifacts[0]!.byteLength).toBeGreaterThan(0);
  expect((await fs.stat(result.artifacts[0]!.path)).size).toBe(result.artifacts[0]!.byteLength);
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain(credential);
  expect(serialized).not.toContain('https://');
}
