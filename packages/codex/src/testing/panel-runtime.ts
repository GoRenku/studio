import fs from 'node:fs/promises';
import path from 'node:path';
import { createLocalProviderAvailabilityReader, type ProviderCatalog } from '@gorenku/studio-core/server';
import { createResourceBlobMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { PanelStateFolder } from '../panel-sessions/panel-state-files.js';
import { createSharpReferenceThumbnails } from '../reference-thumbnails.js';
import { FICTIONAL_PROVIDER_CATALOG } from './fictional-provider-catalog.js';

/** The local edition's panel wiring for tests: records under the test's own folder, media as bytes, sharp thumbnails, fictional providers whose availability comes from keys saved under `root`. */
export function testPanelRuntime(root: string, providerCatalog: ProviderCatalog = FICTIONAL_PROVIDER_CATALOG) {
  return {
    panelState: new PanelStateFolder(path.join(root, 'panel-state')),
    panelMediaDelivery: createResourceBlobMediaDelivery(),
    referenceThumbnails: createSharpReferenceThumbnails(),
    providerCatalog,
    providerAvailability: createLocalProviderAvailabilityReader({ homeDir: root, providerCatalog }),
  };
}

/** Every panel page is the test's one HTML file, read on each resource read as the packaged pages are. */
export function testPanelPages(file: string): PanelPages {
  return { read: async () => await fs.readFile(file, 'utf8') };
}
