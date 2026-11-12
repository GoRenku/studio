import fs from 'node:fs/promises';
import type { StructuredError } from '@gorenku/studio-diagnostics';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import type { PanelMediaLinkExpiryMeta, PanelMediaLinkMimeType, PanelMediaLinkTypeMeta } from '../client.js';
import { createReferenceThumbnail } from '../reference-thumbnails.js';

const PANEL_MEDIA_LINK_MIME_TYPE: PanelMediaLinkMimeType = 'text/uri-list';
const PANEL_MEDIA_LINK_TYPE_META: PanelMediaLinkTypeMeta = 'renku/mediaMimeType';
const PANEL_MEDIA_LINK_EXPIRY_META: PanelMediaLinkExpiryMeta = 'renku/mediaExpiresAt';

/** A project file a panel asked for, already checked to belong to the panel's project. */
export interface PanelMediaFile {
  uri: string;
  absolutePath: string;
  mimeType: string;
  projectName: string;
  projectRelativePath: string;
}

/**
 * How panel media and review references reach the panel: inline bytes, or a
 * link the panel loads directly. `resourceDomains` are the origins those links
 * use, for the panel CSP.
 */
export interface PanelMediaDelivery {
  deliver(file: PanelMediaFile, notFound: () => StructuredError): Promise<ReadResourceResult>;
  /** A small preview of an image file, for review reference tiles. */
  deliverThumbnail(file: PanelMediaFile, notFound: () => StructuredError): Promise<ReadResourceResult>;
  resourceDomains: string[];
}

/** The local edition: every panel media file is sent as base64 bytes, and a thumbnail as a small WebP image. */
export function createResourceBlobMediaDelivery(): PanelMediaDelivery {
  return {
    resourceDomains: [],
    async deliver(file, notFound) {
      return { contents: [{ uri: file.uri, mimeType: file.mimeType, blob: (await readPanelMediaBytes(file.absolutePath, notFound)).toString('base64') }] };
    },
    async deliverThumbnail(file, notFound) {
      const thumbnail = await createReferenceThumbnail(file.absolutePath).catch(() => { throw notFound(); });
      return { contents: [{ uri: file.uri, mimeType: 'image/webp', blob: thumbnail.toString('base64') }] };
    },
  };
}

/** A panel media resource that points at a link; the media's own type and the link's expiry travel in `_meta`. */
export function panelMediaLinkResult(file: PanelMediaFile, link: { url: string; expiresAt: string }): ReadResourceResult {
  return { contents: [{ uri: file.uri, mimeType: PANEL_MEDIA_LINK_MIME_TYPE, text: link.url, _meta: { [PANEL_MEDIA_LINK_TYPE_META]: file.mimeType, [PANEL_MEDIA_LINK_EXPIRY_META]: link.expiresAt } }] };
}

export async function readPanelMediaBytes(absolutePath: string, notFound: () => StructuredError): Promise<Buffer> {
  try {
    return await fs.readFile(absolutePath);
  } catch {
    throw notFound();
  }
}
