import fs from 'node:fs/promises';
import { createResourceBlobMediaDelivery, panelMediaLinkResult, type PanelMediaDelivery } from '@gorenku/studio-codex';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { LinksClient } from '../links/links-client.js';

/** Videos larger than this reach Codex panels as signed links instead of inline bytes. */
export const PANEL_VIDEO_LINK_THRESHOLD_BYTES = 8 * 1024 ** 2;

/** Panel media for the cloud: small files inline, large videos by a one-hour link the front door serves. */
export function createCloudPanelMediaDelivery(links: LinksClient, publicOrigin: string): PanelMediaDelivery {
  const inline = createResourceBlobMediaDelivery();
  return {
    resourceDomains: [publicOrigin],
    async deliver(file, notFound) {
      const size = await fs.stat(file.absolutePath).then((stats) => stats.size, () => -1);
      if (size < 0) throw notFound();
      if (!file.mimeType.startsWith('video/') || size <= PANEL_VIDEO_LINK_THRESHOLD_BYTES) {
        return await inline.deliver(file, notFound);
      }
      const link = await links.createMediaLink(file.projectRef.name, file.projectRelativePath);
      return panelMediaLinkResult(file, link.url);
    },
  };
}

export function requirePublicOrigin(): string {
  const origin = process.env.RENKU_PUBLIC_ORIGIN;
  if (!origin || !/^https?:\/\/[^/]+$/.test(origin)) {
    throw new StructuredError({ code: 'SANDBOX_PUBLIC_ORIGIN_MISSING', message: 'The sandbox was started without RENKU_PUBLIC_ORIGIN.', suggestion: 'The front door passes it when it starts the container.' });
  }
  return origin;
}
