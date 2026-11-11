import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';

/**
 * The sample film's GitHub releases, the one Internet source the sandbox may
 * download from. Renku in the sandbox reads this mirror through its
 * RENKU_SAMPLE_FILM_SOURCE setting: `<mirror>/releases/latest` and
 * `<mirror>/releases/download/<tag>/<archive>`.
 */
const GITHUB_RELEASE_URL = 'https://api.github.com/repos/GoRenku/sample-project/releases/latest';
const GITHUB_DOWNLOAD_PREFIX = 'https://github.com/GoRenku/sample-project/releases/download/';
const GITHUB_HEADERS = { 'User-Agent': 'renku-cloud' };
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;
const ARCHIVE_NAME = /^sample-project-\d+\.\d+\.\d+\.tar\.gz$/;

export const SAMPLE_FILM_MIRROR_PATH = '/sample-film';

/** GitHub's latest-release document with only the fields Renku reads, its archive addresses moved to this mirror. */
export async function serveSampleFilmRelease(mirrorOrigin: string, fetcher: typeof fetch): Promise<Response> {
  const upstream = await fetcher(GITHUB_RELEASE_URL, { headers: { ...GITHUB_HEADERS, Accept: 'application/vnd.github+json' } });
  if (!upstream.ok) {
    return upstreamFailure(`GitHub answered the release request with HTTP ${upstream.status}.`);
  }
  let release: { tag_name?: unknown; assets?: unknown };
  try {
    release = (await upstream.json()) as { tag_name?: unknown; assets?: unknown };
  } catch {
    return upstreamFailure('GitHub returned a release document that is not JSON.');
  }
  const assets = Array.isArray(release.assets) ? (release.assets as Array<{ name?: unknown; size?: unknown; browser_download_url?: unknown } | null>) : [];
  return Response.json({
    tag_name: release.tag_name,
    assets: assets.flatMap((asset) => {
      const address = asset?.browser_download_url;
      if (typeof address !== 'string' || !address.startsWith(GITHUB_DOWNLOAD_PREFIX)) {
        return [];
      }
      const mirrored = `${mirrorOrigin}${SAMPLE_FILM_MIRROR_PATH}/releases/download/${address.slice(GITHUB_DOWNLOAD_PREFIX.length)}`;
      return [{ name: asset!.name, size: asset!.size, browser_download_url: mirrored }];
    }),
  });
}

/** Streams one sample archive from GitHub without holding it in memory. */
export async function serveSampleFilmArchive(tag: string, name: string, fetcher: typeof fetch): Promise<Response> {
  if (!RELEASE_TAG.test(tag) || !ARCHIVE_NAME.test(name)) {
    return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_SAMPLE_FILM_UNKNOWN', message: `No sample film archive ${tag}/${name}.` }));
  }
  const upstream = await fetcher(`${GITHUB_DOWNLOAD_PREFIX}${tag}/${name}`, { headers: GITHUB_HEADERS, redirect: 'follow' });
  if (!upstream.ok || !upstream.body) {
    return upstreamFailure(`GitHub answered the archive request with HTTP ${upstream.status}.`);
  }
  const headers = new Headers({ 'Content-Type': 'application/gzip' });
  const length = upstream.headers.get('Content-Length');
  if (length) {
    headers.set('Content-Length', length);
  }
  return new Response(upstream.body, { status: 200, headers });
}

function upstreamFailure(message: string): Response {
  return errorResponse(502, new StructuredError({ code: 'FRONT_DOOR_SAMPLE_FILM_UNAVAILABLE', message, suggestion: 'Try again in a moment.' }));
}
