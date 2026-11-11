import { sampleFilmDownloadFailedError, sampleFilmSourceInvalidError } from './sample-film-errors.js';

export const SAMPLE_FILM_PROJECT_NAME = 'sample-project';

/**
 * Where the sample film's latest release and archive come from. GitHub by
 * default; the RENKU_SAMPLE_FILM_SOURCE process setting names a mirror that
 * serves GitHub's release document at `<source>/releases/latest` and the
 * archives under `<source>/releases/download/`. The cloud sandbox, which has
 * no Internet, sets it to the front door.
 */
export interface SampleFilmSource {
  releaseUrl: string;
  downloadPrefix: string;
}

const GITHUB_SAMPLE_FILM_SOURCE: SampleFilmSource = {
  releaseUrl: 'https://api.github.com/repos/GoRenku/sample-project/releases/latest',
  downloadPrefix: 'https://github.com/GoRenku/sample-project/releases/download/',
};

export function resolveSampleFilmSource(configured: string | undefined = process.env.RENKU_SAMPLE_FILM_SOURCE): SampleFilmSource {
  if (configured === undefined || configured === '') {
    return GITHUB_SAMPLE_FILM_SOURCE;
  }
  let origin: URL;
  try {
    origin = new URL(configured);
  } catch {
    throw sampleFilmSourceInvalidError(configured);
  }
  if ((origin.protocol !== 'https:' && origin.protocol !== 'http:') || origin.search || origin.hash) {
    throw sampleFilmSourceInvalidError(configured);
  }
  const base = origin.href.replace(/\/+$/, '');
  return { releaseUrl: `${base}/releases/latest`, downloadPrefix: `${base}/releases/download/` };
}

export interface SampleFilmRelease {
  /** Version reported by the latest published GitHub Release. */
  version: string;
  archiveUrl: string;
  /** Download size reported by GitHub, when available. */
  archiveBytes: number | null;
}

export async function resolveSampleFilmRelease(
  fetcher: typeof fetch,
  source: SampleFilmSource = resolveSampleFilmSource()
): Promise<SampleFilmRelease> {
  let release: unknown;
  try {
    const response = await fetcher(source.releaseUrl, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(`GitHub answered with HTTP ${response.status}.`);
    }
    release = await response.json();
  } catch (error) {
    throw sampleFilmDownloadFailedError(
      `Could not read the latest sample release: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return readSampleFilmRelease(release, source);
}

function readSampleFilmRelease(value: unknown, source: SampleFilmSource): SampleFilmRelease {
  const release = value as { tag_name?: unknown; assets?: unknown } | null;
  if (typeof release?.tag_name !== 'string' || !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
    !Array.isArray(release.assets)) {
    throw sampleFilmDownloadFailedError('GitHub did not return a sample release with a version and assets.');
  }
  const version = release.tag_name.slice(1);
  const asset = release.assets.find((entry: { name?: unknown } | null) =>
    entry?.name === `sample-project-${version}.tar.gz`
  ) as { browser_download_url?: unknown; size?: unknown } | undefined;
  const urlPrefix = `${source.downloadPrefix}${release.tag_name}/`;
  if (typeof asset?.browser_download_url !== 'string' || !asset.browser_download_url.startsWith(urlPrefix)) {
    throw sampleFilmDownloadFailedError(`The latest sample release has no sample-project-${version}.tar.gz download.`);
  }
  return {
    version,
    archiveUrl: asset.browser_download_url,
    archiveBytes: typeof asset.size === 'number' && Number.isSafeInteger(asset.size) && asset.size > 0
      ? asset.size : null,
  };
}
