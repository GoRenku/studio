import fs from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { createMediaProviders } from '@gorenku/studio-engines';
import { createProviderTestContext, isPaidProviderTestEnabled } from './provider-test-context.js';

const voiceId = process.env.ELEVENLABS_TEST_SHARED_VOICE_ID ?? 'YKrm0N1EAM9Bw27j8kuD';
const describeIf = isPaidProviderTestEnabled('RUN_ELEVENLABS_VOICE_SAMPLE_TEST') ? describe : describe.skip;

describeIf('ElevenLabs voice sample smoke test', () => {
  let cleanup: (() => Promise<void>) | undefined;
  afterAll(async () => cleanup?.());

  it('downloads a playable existing sample without generation', async () => {
    const test = await createProviderTestContext('elevenlabs');
    cleanup = test.cleanup;
    const elevenLabs = createMediaProviders().find((provider) => provider.id === 'elevenlabs')!;
    const result = await elevenLabs.execute({
      model: 'voice-sample-audio',
      input: { voiceId },
    }, test.context);
    expect(result).toMatchObject({
      provider: 'elevenlabs',
      model: 'voice-sample-audio',
      artifacts: [{ mimeType: 'audio/mpeg', byteLength: expect.any(Number) }],
      receipt: expect.objectContaining({ voiceId }),
    });
    expect(result.artifacts).toHaveLength(1);
    const artifact = result.artifacts[0]!;
    expect(artifact.byteLength).toBeGreaterThan(0);
    expect((await fs.stat(artifact.path)).size).toBe(artifact.byteLength);
  });
});
