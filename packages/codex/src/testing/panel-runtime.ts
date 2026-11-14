import path from 'node:path';
import { createLocalProviderAvailabilityReader, type ProviderCatalog } from '@gorenku/studio-core/server';
import { createResourceBlobMediaDelivery } from '../panel-sessions/media-delivery.js';
import { PanelStateFolder } from '../panel-sessions/panel-state-files.js';
import { FICTIONAL_PROVIDER_CATALOG } from './fictional-provider-catalog.js';

/** The local edition's panel wiring for tests: records under the test's own folder, media as bytes, fictional providers whose availability comes from keys saved under `root`. */
export function testPanelRuntime(root: string, providerCatalog: ProviderCatalog = FICTIONAL_PROVIDER_CATALOG) {
  return {
    panelState: new PanelStateFolder(path.join(root, 'panel-state')),
    panelMediaDelivery: createResourceBlobMediaDelivery(),
    providerCatalog,
    providerAvailability: createLocalProviderAvailabilityReader({ homeDir: root, providerCatalog }),
  };
}
