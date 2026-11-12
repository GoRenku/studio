import path from 'node:path';
import { createLocalProviderAvailabilityReader } from '@gorenku/studio-core/server';
import { createResourceBlobMediaDelivery } from '../panel-sessions/media-delivery.js';

/** The local edition's panel wiring for tests: records under the test's own folder, media as bytes, availability from keys saved under `root`. */
export function testPanelRuntime(root: string) {
  return {
    panelStateFolder: path.join(root, 'panel-state'),
    panelMediaDelivery: createResourceBlobMediaDelivery(),
    providerAvailability: createLocalProviderAvailabilityReader({ homeDir: root }),
  };
}
