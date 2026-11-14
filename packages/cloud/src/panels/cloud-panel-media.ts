import path from 'node:path';
import type { CodexServerEditionParts } from '@gorenku/studio-cli/codex-server-composition';
import { transformStoredImage, type PreviewBindings } from '../agent-tools/media-previews.js';
import { linkUrl, signLink, type LinkSigningEnv } from '../links/link-tokens.js';

/** Codex's contracts for panel media and reference thumbnails, which these implement. */
type PanelMediaDelivery = CodexServerEditionParts['panelMediaDelivery'];
type ReferenceThumbnails = CodexServerEditionParts['referenceThumbnails'];

/**
 * Panel media in Renku Cloud: every panel media file and review reference by
 * a one-hour link that the front door serves from R2 with its real content
 * type and byte ranges, the same stored-object delivery as Studio's files.
 * The panels' CSP allows the front door's origin; the link carries its
 * expiry, so a panel reads the resource again before it stops working.
 */
export function createCloudPanelMediaDelivery(input: { env: LinkSigningEnv; accountId: string }): PanelMediaDelivery {
  return {
    resourceDomains: [input.env.PUBLIC_ORIGIN],
    async deliver(file, notFound) {
      if (file.delivery.kind !== 'storedObject') throw notFound();
      const { key, sha256, size } = file.delivery;
      const { token, expiresAt } = await signLink(input.env, {
        kind: 'media', accountId: input.accountId, blobKey: key, sha256, size, fileName: path.posix.basename(file.projectRelativePath), contentType: file.mimeType,
      });
      return { kind: 'link', url: linkUrl(input.env, 'media', token), expiresAt };
    },
  };
}

/**
 * Review reference thumbnails in Renku Cloud: the stored image resized to
 * WebP by Cloudflare Images. A deploy without the Images binding fails as
 * renku_view does, naming what to enable.
 */
export function createImagesReferenceThumbnails(input: { bucket: R2Bucket; bindings: PreviewBindings }): ReferenceThumbnails {
  return {
    async create({ file, maxEdge, notFound }) {
      if (file.delivery.kind !== 'storedObject') throw notFound();
      const thumbnail = await transformStoredImage({
        bucket: input.bucket,
        bindings: input.bindings,
        image: { path: file.projectRelativePath, blobKey: file.delivery.key },
        transform: { width: maxEdge, height: maxEdge, fit: 'scale-down' },
        output: { format: 'image/webp', quality: 70 },
      });
      return thumbnail.bytes;
    },
  };
}
