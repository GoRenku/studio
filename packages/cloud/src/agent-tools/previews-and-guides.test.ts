import { describe, expect, it } from 'vitest';
import { openTestCloud, type TestAgent, type TestCloud } from '../testing/test-cloud.js';
import type { PreviewBindings } from './media-previews.js';

/** Stand-ins for the Images and Media bindings: each records what it was asked and answers fixed JPEG bytes. */
function previewBindings() {
  const asked: { binding: string; transform?: unknown; output?: unknown; bytes: string }[] = [];
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const read = async (stream: ReadableStream<Uint8Array>) => new TextDecoder().decode(await new Response(stream).arrayBuffer());
  const bindings: PreviewBindings = {
    IMAGES: {
      input: (stream: ReadableStream<Uint8Array>) => {
        const call: (typeof asked)[number] = { binding: 'IMAGES', bytes: '' };
        asked.push(call);
        const transformer = {
          transform: (transform: unknown) => (call.transform = transform, transformer),
          output: async (output: unknown) => {
            call.output = output;
            call.bytes = await read(stream);
            return { image: () => new Response(jpeg).body!, contentType: () => 'image/jpeg', response: () => new Response(jpeg) };
          },
        };
        return transformer;
      },
    } as unknown as ImagesBinding,
    MEDIA: {
      input: (stream: ReadableStream<Uint8Array>) => {
        const call: (typeof asked)[number] = { binding: 'MEDIA', bytes: '' };
        asked.push(call);
        return {
          transform: (transform: unknown) => (call.transform = transform, {
            output: (output: unknown) => {
              call.output = output;
              return { media: async () => (call.bytes = await read(stream), new Response(jpeg).body!), contentType: async () => 'image/jpeg', response: async () => new Response(jpeg) };
            },
          }),
        };
      },
    } as unknown as MediaBinding,
  };
  return { bindings, asked };
}

async function openWithProject(previews?: PreviewBindings): Promise<{ cloud: TestCloud; agent: TestAgent }> {
  const cloud = await openTestCloud({ previews });
  const agent = await cloud.connect();
  await agent.call('renku_command', { commands: [
    { args: ['create', 'harbor', '--title', 'Harbor', '--json'] },
    { args: ['about'], files: { 'tmp/stills/dawn.png': 'dawn pixels', 'tmp/stills/dusk.jpg': 'dusk pixels', 'tmp/takes/waves.mp4': 'wave frames' } },
  ] });
  return { cloud, agent };
}

describe('renku_view', () => {
  it('D1: returns image previews of at most 1,024 pixels on the long edge, made by Cloudflare Images, at most 8 per call', async () => {
    const { bindings, asked } = previewBindings();
    const { agent } = await openWithProject(bindings);
    const result = await agent.callRaw('renku_view', { paths: ['tmp/stills/dawn.png', 'tmp/stills/dusk.jpg'] });
    expect(result.content).toEqual([
      { type: 'text', text: 'tmp/stills/dawn.png' }, { type: 'image', data: '/9j/2Q==', mimeType: 'image/jpeg' },
      { type: 'text', text: 'tmp/stills/dusk.jpg' }, { type: 'image', data: '/9j/2Q==', mimeType: 'image/jpeg' },
    ]);
    expect(asked).toEqual([
      { binding: 'IMAGES', transform: { width: 1024, height: 1024, fit: 'scale-down' }, output: { format: 'image/jpeg', quality: 82 }, bytes: 'dawn pixels' },
      { binding: 'IMAGES', transform: { width: 1024, height: 1024, fit: 'scale-down' }, output: { format: 'image/jpeg', quality: 82 }, bytes: 'dusk pixels' },
    ]);
    const tooMany = await agent.call('renku_view', { paths: ['tmp/takes/waves.mp4', 'tmp/stills/dawn.png'], videoTimes: [0, 1, 2, 3, 4, 5, 6, 7] });
    expect(tooMany).toMatchObject({ error: { code: 'CLOUD_VIEW_UNSUPPORTED' } });
  });

  it('D3: returns video frames at the times asked for, taken by Media Transformations', async () => {
    const { bindings, asked } = previewBindings();
    const { agent } = await openWithProject(bindings);
    const result = await agent.callRaw('renku_view', { paths: ['tmp/takes/waves.mp4'], videoTimes: [0, 2.5] });
    expect(result.content.filter((item) => item.type === 'text')).toEqual([{ type: 'text', text: 'tmp/takes/waves.mp4 at 0s' }, { type: 'text', text: 'tmp/takes/waves.mp4 at 2.5s' }]);
    expect(asked.map(({ binding, transform, output, bytes }) => ({ binding, transform, output, bytes }))).toEqual([0, 2.5].map((time) => ({
      binding: 'MEDIA', transform: { width: 1024, height: 1024, fit: 'scale-down' }, output: { mode: 'frame', time: `${time}s`, format: 'jpg' }, bytes: 'wave frames',
    })));
  });

  it('D3: a deploy without the Images or Media binding fails clearly, naming what to enable', async () => {
    const { agent } = await openWithProject();
    const frame = await agent.call('renku_view', { paths: ['tmp/takes/waves.mp4'] }) as { error: { code: string; suggestion: string } };
    expect(frame.error.code).toBe('CLOUD_VIEW_MEDIA_UNAVAILABLE');
    expect(frame.error.suggestion).toContain('"media": { "binding": "MEDIA" }');
    const image = await agent.call('renku_view', { paths: ['tmp/stills/dawn.png'] }) as { error: { code: string; suggestion: string } };
    expect(image.error.code).toBe('CLOUD_VIEW_IMAGES_UNAVAILABLE');
    expect(image.error.suggestion).toContain('"images": { "binding": "IMAGES" }');
  });

  it('reports an account that refuses a preview with the service\'s error and what to enable', async () => {
    const { bindings } = previewBindings();
    const refusing = { ...bindings, IMAGES: { input: () => ({ transform: () => ({ output: async () => { throw Object.assign(new Error('Images is not enabled for this account'), { code: 9520 }); } }) }) } as unknown as ImagesBinding };
    const { agent } = await openWithProject(refusing);
    const answer = await agent.call('renku_view', { paths: ['tmp/stills/dawn.png'] }) as { error: { code: string; message: string; suggestion: string } };
    expect(answer.error).toMatchObject({ code: 'CLOUD_VIEW_PREVIEW_FAILED', message: expect.stringContaining('(error 9520)') });
    expect(answer.error.suggestion).toContain('Enable Cloudflare Images');
  });
});

describe('renku_guide', () => {
  it('lists the bundled skills and reads a skill and one of its reference files', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const listed = await agent.call('renku_guide', {}) as { skills: { name: string; description: string }[] };
    expect(listed.skills.map((skill) => skill.name)).toContain('media-producer');
    expect(listed.skills.every((skill) => skill.description.length > 0)).toBe(true);
    expect(await agent.call('renku_guide', { name: 'media-producer' })).toMatchObject({ name: 'media-producer', text: expect.stringContaining('---') });
    expect(await agent.call('renku_guide', { name: 'media-producer/references/default-models.json' })).toMatchObject({ text: expect.stringContaining('generationTypes') });
    expect(await agent.call('renku_guide', { name: 'media-producer/../../etc/passwd.md' })).toMatchObject({ error: { code: 'CLOUD_GUIDE_NOT_FOUND' } });
  });
});
