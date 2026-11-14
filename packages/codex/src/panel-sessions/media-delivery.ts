import fs from 'node:fs/promises';
import type { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectFileDelivery } from '@gorenku/studio-core/server';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import type { PanelMediaLinkExpiryMeta, PanelMediaLinkMimeType, PanelMediaLinkTypeMeta } from '../client.js';

const PANEL_MEDIA_LINK_MIME_TYPE: PanelMediaLinkMimeType = 'text/uri-list';
const PANEL_MEDIA_LINK_TYPE_META: PanelMediaLinkTypeMeta = 'renku/mediaMimeType';
const PANEL_MEDIA_LINK_EXPIRY_META: PanelMediaLinkExpiryMeta = 'renku/mediaExpiresAt';

/** A project file a panel asked for, already checked to belong to the panel's project, with how its Project delivers its bytes. */
export interface PanelMediaFile {
  uri: string;
  delivery: ProjectFileDelivery;
  mimeType: string;
  projectName: string;
  projectRelativePath: string;
}

/** What a runtime delivers for one panel media file: its bytes, or a link the panel loads directly. */
export type PanelMediaContent =
  | { kind: 'bytes'; bytes: Uint8Array }
  | { kind: 'link'; url: string; expiresAt: string };

/**
 * How panel media and review references reach the panel: inline bytes, or a
 * link the panel loads directly. `resourceDomains` are the origins those links
 * use, for the panel CSP.
 */
export interface PanelMediaDelivery {
  deliver(file: PanelMediaFile, notFound: () => StructuredError): Promise<PanelMediaContent>;
  resourceDomains: string[];
}

/** The local edition: every panel media file is read from this computer and sent as bytes. */
export function createResourceBlobMediaDelivery(): PanelMediaDelivery {
  return {
    resourceDomains: [],
    async deliver(file, notFound) {
      if (file.delivery.kind !== 'localFile') throw notFound();
      return { kind: 'bytes', bytes: await readPanelMediaBytes(file.delivery.absolutePath, notFound) };
    },
  };
}

/** The panel media resource of what the delivery gave: base64 bytes, or a link whose media type and expiry travel in `_meta`. */
export function panelMediaResourceResult(file: PanelMediaFile, content: PanelMediaContent): ReadResourceResult {
  if (content.kind === 'bytes') return { contents: [{ uri: file.uri, mimeType: file.mimeType, blob: Buffer.from(content.bytes.buffer, content.bytes.byteOffset, content.bytes.byteLength).toString('base64') }] };
  return { contents: [{ uri: file.uri, mimeType: PANEL_MEDIA_LINK_MIME_TYPE, text: content.url, _meta: { [PANEL_MEDIA_LINK_TYPE_META]: file.mimeType, [PANEL_MEDIA_LINK_EXPIRY_META]: content.expiresAt } }] };
}

async function readPanelMediaBytes(absolutePath: string, notFound: () => StructuredError): Promise<Buffer> {
  try {
    return await fs.readFile(absolutePath);
  } catch {
    throw notFound();
  }
}
