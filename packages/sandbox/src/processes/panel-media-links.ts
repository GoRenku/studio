import fs from 'node:fs/promises';
import { createResourceBlobMediaDelivery, panelMediaLinkResult, type PanelMediaDelivery, type PanelMediaFile } from '@gorenku/studio-codex';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { LinksClient } from '../links/links-client.js';

/**
 * Panel media for the cloud: every file and review reference by a one-hour
 * link the front door serves. The link carries its expiry, so a panel reads
 * the resource again before it stops working. Review thumbnails stay small
 * inline images, as locally, so review tiles never load full-size media.
 */
export function createCloudPanelMediaDelivery(links: LinksClient, publicOrigin: string): PanelMediaDelivery {
  const deliver = async (file: PanelMediaFile, notFound: () => StructuredError) => {
    const isFile = await fs.stat(file.absolutePath).then((stats) => stats.isFile(), () => false);
    if (!isFile) throw notFound();
    return panelMediaLinkResult(file, await links.createMediaLink(file.projectName, file.projectRelativePath));
  };
  return {
    resourceDomains: [publicOrigin],
    deliver,
    deliverThumbnail: createResourceBlobMediaDelivery().deliverThumbnail,
  };
}

export function requirePublicOrigin(): string {
  const origin = process.env.RENKU_PUBLIC_ORIGIN;
  if (!origin || !/^https?:\/\/[^/]+$/.test(origin)) {
    throw new StructuredError({ code: 'SANDBOX_PUBLIC_ORIGIN_MISSING', message: 'The sandbox was started without RENKU_PUBLIC_ORIGIN.', suggestion: 'The front door passes it when it starts the container.' });
  }
  return origin;
}
