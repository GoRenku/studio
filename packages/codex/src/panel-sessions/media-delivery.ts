import fs from 'node:fs/promises';
import type { StructuredError } from '@gorenku/studio-diagnostics';
import type { StudioProjectRef } from '@gorenku/studio-core/server';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import type { PanelMediaLinkMimeType, PanelMediaLinkTypeMeta } from '../client.js';

const PANEL_MEDIA_LINK_MIME_TYPE: PanelMediaLinkMimeType = 'text/uri-list';
const PANEL_MEDIA_LINK_TYPE_META: PanelMediaLinkTypeMeta = 'renku/mediaMimeType';

/** A project file a panel asked for, already checked to belong to the panel's project. */
export interface PanelMediaFile {
  uri: string;
  absolutePath: string;
  mimeType: string;
  projectRef: StudioProjectRef;
  projectRelativePath: string;
}

/**
 * How panel media reaches the panel: inline bytes, or a link the panel loads
 * directly. `resourceDomains` are the origins those links use, for the panel CSP.
 */
export interface PanelMediaDelivery {
  deliver(file: PanelMediaFile, notFound: () => StructuredError): Promise<ReadResourceResult>;
  resourceDomains: string[];
}

/** The local edition: every panel media file is sent as base64 bytes. */
export function createResourceBlobMediaDelivery(): PanelMediaDelivery {
  return {
    resourceDomains: [],
    async deliver(file, notFound) {
      return { contents: [{ uri: file.uri, mimeType: file.mimeType, blob: (await readPanelMediaBytes(file.absolutePath, notFound)).toString('base64') }] };
    },
  };
}

/** A panel media resource that points at a link; the media's own type travels in `_meta`. */
export function panelMediaLinkResult(file: PanelMediaFile, url: string): ReadResourceResult {
  return { contents: [{ uri: file.uri, mimeType: PANEL_MEDIA_LINK_MIME_TYPE, text: url, _meta: { [PANEL_MEDIA_LINK_TYPE_META]: file.mimeType } }] };
}

export async function readPanelMediaBytes(absolutePath: string, notFound: () => StructuredError): Promise<Buffer> {
  try {
    return await fs.readFile(absolutePath);
  } catch {
    throw notFound();
  }
}
