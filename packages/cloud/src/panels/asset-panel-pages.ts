import type { PanelPages } from '@gorenku/studio-codex';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** Where scripts/assemble-static-assets.mjs puts the panel pages among the Worker's static assets; the front door serves no browser from it. */
export const PANEL_PAGES_ASSET_FOLDER = '/codex-panels/';
/** ASSETS answers by path; the origin is never used. */
const ASSETS_ORIGIN = 'https://assets.invalid';

function panelPagesMissing(detail: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PANEL_PAGE_MISSING',
    message: `Renku Cloud's static assets do not hold the Codex panel pages: ${detail}.`,
    suggestion: 'Deploy Renku Cloud with its assembled static assets (pnpm --filter @gorenku/studio-cloud run build:bundle-inputs).',
  });
}

async function readAsset(assets: Fetcher, name: string): Promise<Response> {
  return await assets.fetch(new Request(`${ASSETS_ORIGIN}${PANEL_PAGES_ASSET_FOLDER}${name}`));
}

/** The page names the assembled assets hold. The assets answer a missing file with Studio's page, so its list is read first. */
async function readPageNames(assets: Fetcher): Promise<ReadonlySet<string>> {
  const response = await readAsset(assets, 'pages.json');
  let listed: unknown = null;
  try {
    listed = await response.json();
  } catch {
    // Studio's page, or no answer at all: the list is missing.
  }
  const pages = (listed as { pages?: unknown } | null)?.pages;
  if (!Array.isArray(pages) || !pages.every((page) => typeof page === 'string')) throw panelPagesMissing('pages.json is missing or unreadable');
  return new Set(pages);
}

/**
 * The Codex panel pages as Renku Cloud serves them: Studio's built pages
 * among the Worker's static assets, read through the ASSETS binding when a
 * panel's page is read, so the pages are not part of the Worker's code.
 */
export function createAssetPanelPages(assets: Fetcher): PanelPages {
  let names: Promise<ReadonlySet<string>> | undefined;
  return {
    async read(page) {
      if (!names) {
        names = readPageNames(assets);
        // A failed listing is not kept, so the next read lists again.
        names.catch(() => (names = undefined));
      }
      if (!(await names).has(page)) throw panelPagesMissing(`${page} is not among them`);
      const response = await readAsset(assets, `${page}.html`);
      if (!response.ok) {
        await response.body?.cancel();
        throw panelPagesMissing(`${page} answered ${response.status}`);
      }
      return await response.text();
    },
  };
}
