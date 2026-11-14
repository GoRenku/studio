import { describe, expect, it } from 'vitest';
import { containerRequest } from './container-request.js';

describe('requests sent into the container', () => {
  it('use plain HTTP and keep everything else', async () => {
    const request = containerRequest(new Request('https://app.gorenku.com/studio-api/scenes?episode=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title":"Opening"}',
    }));
    expect(request.url).toBe('http://app.gorenku.com/studio-api/scenes?episode=1');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(await request.text()).toBe('{"title":"Opening"}');
  });

  it('pass plain HTTP requests through as they are', () => {
    const request = new Request('http://sandbox/media-file?project=p&path=a.mp4');
    expect(containerRequest(request)).toBe(request);
  });
});
