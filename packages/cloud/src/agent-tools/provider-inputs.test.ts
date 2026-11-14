import { describe, expect, it } from 'vitest';
import { openTestCloud } from '../testing/test-cloud.js';

const REVIEW = 'tmp/operations/media-generation/harbor-still.json';
const SCHEMA = {
  type: 'object',
  required: ['prompt'],
  properties: { prompt: { type: 'string' }, image_url: { type: 'string' } },
};

describe('reference files reaching the provider', () => {
  it('F7: a native request carries a 24-hour provider-input link for each reference file, served with its bytes and real type', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const review = {
      provider: 'fal-ai', model: 'fal-ai/flux/dev', mediaKind: 'image', prompt: 'A harbor at dawn',
      request: { prompt: 'A harbor at dawn', image_url: { $file: 'tmp/refs/ada.png', mimeType: 'image/png', reviewLabel: 'Ada' } },
    };
    const prepared = await agent.call('renku_command', { commands: [
      { args: ['create', 'harbor', '--title', 'Harbor', '--json'] },
      { args: ['generation', 'schema', 'record', '--provider', 'fal-ai', '--model', 'fal-ai/flux/dev', '--file', 'tmp/schema.json', '--json'], files: { 'tmp/schema.json': JSON.stringify(SCHEMA) } },
      { args: ['generation', 'validate', '--file', REVIEW, '--json'], files: { [REVIEW]: JSON.stringify(review), 'tmp/refs/ada.png': 'ada pixels' } },
    ] }) as { results: { outcome: string; stdout?: string; stderr?: string }[] };
    expect(prepared.results.map((result) => result.outcome), JSON.stringify(prepared.results.map((result) => result.stderr))).toEqual(['succeeded', 'succeeded', 'succeeded']);
    const { requestSha256 } = JSON.parse(prepared.results[2]!.stdout!) as { requestSha256: string };

    const built = await agent.call('renku_command', { commands: [
      { args: ['generation', 'native-request', '--file', REVIEW, '--expected-request-sha256', requestSha256, '--json'] },
    ] }) as { results: { outcome: string; stdout?: string; stderr?: string }[] };
    expect(built.results[0]!.outcome, built.results[0]!.stderr).toBe('succeeded');
    const { results } = JSON.parse(built.results[0]!.stdout!) as { results: { request: { input: { image_url: string } } }[] };
    const link = results[0]!.request.input.image_url;
    expect(link).toMatch(/^https:\/\/renku-cloud\.test\/cloud\/links\/provider-input\//);

    const fetched = await cloud.fetch(link);
    expect({ status: fetched.status, type: fetched.headers.get('Content-Type'), text: await fetched.text() }).toEqual({ status: 200, type: 'image/png', text: 'ada pixels' });
    const downloads = await agent.call('renku_download', { paths: ['tmp/refs/ada.png'], providerInput: true }) as { files: { expiresAt: string; contentType: string }[] };
    expect(downloads.files[0]!.contentType).toBe('image/png');
    expect(Date.parse(downloads.files[0]!.expiresAt) - Date.now()).toBeGreaterThan(23 * 60 * 60_000);
  });
});
