import { describe, expect, it } from 'vitest';
import { resolveSampleFilmRelease, resolveSampleFilmSource } from './sample-film-release.js';

const archiveUrl = 'https://github.com/GoRenku/sample-project/releases/download/v3.2.1/sample-project-3.2.1.tar.gz';

function release(size?: number) {
  return {
    tag_name: 'v3.2.1',
    assets: [{ name: 'sample-project-3.2.1.tar.gz', browser_download_url: archiveUrl, size }],
  };
}

describe('latest sample film release', () => {
  it('reads the latest published release and the size supplied by GitHub', async () => {
    const requests: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      requests.push(String(url));
      return Response.json(release(123_456));
    }) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).resolves.toEqual({
      version: '3.2.1', archiveUrl, archiveBytes: 123_456,
    });
    expect(requests).toEqual(['https://api.github.com/repos/GoRenku/sample-project/releases/latest']);
  });

  it.each([undefined, 0])('allows a release without a usable size (%s)', async (size) => {
    const fetcher = (async () => Response.json(release(size))) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).resolves.toEqual({
      version: '3.2.1', archiveUrl, archiveBytes: null,
    });
  });

  it.each([404, 403, 503])('reports GitHub HTTP %s as a structured download error', async (status) => {
    const fetcher = (async () => new Response(null, { status })) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).rejects.toMatchObject({
      code: 'SAMPLE_FILM_DOWNLOAD_FAILED', message: expect.stringContaining(`HTTP ${status}`),
    });
  });

  it.each([
    null,
    { tag_name: 'v3.2.1', assets: [] },
    { tag_name: 'v3.2.1', assets: [{ name: 'unrelated.zip' }] },
    { tag_name: 'v3.2.1', assets: [{ ...release().assets[0], browser_download_url: 'file:///tmp/sample.tar.gz' }] },
  ])('reports missing or invalid release assets', async (body) => {
    const fetcher = (async () => Response.json(body)) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).rejects.toMatchObject({ code: 'SAMPLE_FILM_DOWNLOAD_FAILED' });
  });

  it('reports a failed release request', async () => {
    const fetcher = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).rejects.toMatchObject({ code: 'SAMPLE_FILM_DOWNLOAD_FAILED' });
  });

  it('reports an invalid JSON response', async () => {
    const fetcher = (async () => new Response('not JSON')) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher)).rejects.toMatchObject({ code: 'SAMPLE_FILM_DOWNLOAD_FAILED' });
  });
});

describe('sample film source', () => {
  const mirror = resolveSampleFilmSource('http://downloads.renku.internal/sample-film/');
  const mirroredArchiveUrl = 'http://downloads.renku.internal/sample-film/releases/download/v3.2.1/sample-project-3.2.1.tar.gz';

  it('is GitHub unless a mirror is configured', () => {
    expect(resolveSampleFilmSource(undefined)).toEqual({
      releaseUrl: 'https://api.github.com/repos/GoRenku/sample-project/releases/latest',
      downloadPrefix: 'https://github.com/GoRenku/sample-project/releases/download/',
    });
    expect(mirror).toEqual({
      releaseUrl: 'http://downloads.renku.internal/sample-film/releases/latest',
      downloadPrefix: 'http://downloads.renku.internal/sample-film/releases/download/',
    });
  });

  it('reads the release and archive from a configured mirror', async () => {
    const requests: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      requests.push(String(url));
      return Response.json({ tag_name: 'v3.2.1', assets: [{ name: 'sample-project-3.2.1.tar.gz', browser_download_url: mirroredArchiveUrl, size: 9 }] });
    }) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher, mirror)).resolves.toEqual({
      version: '3.2.1', archiveUrl: mirroredArchiveUrl, archiveBytes: 9,
    });
    expect(requests).toEqual(['http://downloads.renku.internal/sample-film/releases/latest']);
  });

  it('refuses a mirror release whose archive is elsewhere', async () => {
    const fetcher = (async () => Response.json(release(9))) as typeof fetch;

    await expect(resolveSampleFilmRelease(fetcher, mirror)).rejects.toMatchObject({ code: 'SAMPLE_FILM_DOWNLOAD_FAILED' });
  });

  it.each(['not an address', 'file:///srv/sample', 'https://mirror.example/sample?token=1'])('reports an unusable setting (%s)', (configured) => {
    expect(() => resolveSampleFilmSource(configured)).toThrow(expect.objectContaining({ code: 'SAMPLE_FILM_SOURCE_INVALID' }));
  });
});
