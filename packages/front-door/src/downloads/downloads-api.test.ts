import { describe, expect, it } from 'vitest';
import { handleDownloadsRequest } from './downloads-api.js';

const GITHUB_ARCHIVE = 'https://github.com/GoRenku/sample-project/releases/download/v1.0.0/sample-project-1.0.0.tar.gz';

function recordingFetch(answer: (url: string) => Response) {
  const requests: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    requests.push(String(input));
    return answer(String(input));
  }) as typeof fetch;
  return { fetcher, requests };
}

function get(path: string, method = 'GET'): Request {
  return new Request(`http://downloads.renku.internal${path}`, { method });
}

describe('sample film mirror', () => {
  it('serves the latest release with archive addresses moved to the mirror', async () => {
    const { fetcher, requests } = recordingFetch(() => Response.json({
      tag_name: 'v1.0.0',
      body: 'release notes the sandbox never sees',
      assets: [
        { name: 'sample-project-1.0.0.tar.gz', size: 432_951_355, browser_download_url: GITHUB_ARCHIVE },
        { name: 'elsewhere.tar.gz', size: 1, browser_download_url: 'https://example.com/elsewhere.tar.gz' },
      ],
    }));

    const response = await handleDownloadsRequest(get('/sample-film/releases/latest'), fetcher);

    expect(requests).toEqual(['https://api.github.com/repos/GoRenku/sample-project/releases/latest']);
    expect(await response.json()).toEqual({
      tag_name: 'v1.0.0',
      assets: [{
        name: 'sample-project-1.0.0.tar.gz',
        size: 432_951_355,
        browser_download_url: 'http://downloads.renku.internal/sample-film/releases/download/v1.0.0/sample-project-1.0.0.tar.gz',
      }],
    });
  });

  it('streams a sample archive from GitHub', async () => {
    const { fetcher, requests } = recordingFetch(() => new Response('archive bytes', { headers: { 'Content-Length': '13' } }));

    const response = await handleDownloadsRequest(get('/sample-film/releases/download/v1.0.0/sample-project-1.0.0.tar.gz'), fetcher);

    expect(requests).toEqual([GITHUB_ARCHIVE]);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Length')).toBe('13');
    expect(await response.text()).toBe('archive bytes');
  });

  it.each([
    '/sample-film/releases/download/v1.0.0/other.tar.gz',
    '/sample-film/releases/download/main/sample-project-1.0.0.tar.gz',
    '/sample-film/releases/download/v1.0.0/..%2Fsample-project-1.0.0.tar.gz',
  ])('refuses anything but a sample archive (%s)', async (path) => {
    const { fetcher, requests } = recordingFetch(() => new Response('unexpected'));

    const response = await handleDownloadsRequest(get(path), fetcher);

    expect(response.status).toBe(404);
    expect(requests).toEqual([]);
  });

  it('answers only known endpoints', async () => {
    const { fetcher, requests } = recordingFetch(() => new Response('unexpected'));

    expect((await handleDownloadsRequest(get('/elsewhere'), fetcher)).status).toBe(404);
    expect((await handleDownloadsRequest(get('/sample-film/releases/latest', 'POST'), fetcher)).status).toBe(404);
    expect(requests).toEqual([]);
  });

  it('reports GitHub failures as structured errors', async () => {
    const refused = recordingFetch(() => new Response(null, { status: 503 }));
    const unreachable = (async () => { throw new TypeError('network down'); }) as typeof fetch;

    const failed = await handleDownloadsRequest(get('/sample-film/releases/latest'), refused.fetcher);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({ error: { code: 'FRONT_DOOR_SAMPLE_FILM_UNAVAILABLE' } });
    const unreached = await handleDownloadsRequest(get('/sample-film/releases/download/v1.0.0/sample-project-1.0.0.tar.gz'), unreachable);
    expect(await unreached.json()).toMatchObject({ error: { code: 'FRONT_DOOR_SAMPLE_FILM_UNAVAILABLE' } });
  });
});
