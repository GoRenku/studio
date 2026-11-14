import sharp from 'sharp';
import type { StructuredError } from '@gorenku/studio-diagnostics';
import type { PanelMediaFile } from './panel-sessions/media-delivery.js';

/** Review reference thumbnails are WebP images at most this many pixels on each edge, never larger than the original. */
export const REFERENCE_THUMBNAIL_EDGE = 256;

/**
 * Makes the small WebP preview a review reference tile shows, at most
 * `maxEdge` pixels on each edge. Each edition composes its own: sharp on a
 * person's computer, Cloudflare Images in Renku Cloud. A file the maker
 * cannot read fails with `notFound()`.
 */
export interface ReferenceThumbnails {
  create(input: { file: PanelMediaFile; maxEdge: number; notFound: () => StructuredError }): Promise<Uint8Array>;
}

/** The local edition's thumbnails, made with sharp from the file on this computer. */
export function createSharpReferenceThumbnails(): ReferenceThumbnails {
  return {
    async create({ file, maxEdge, notFound }) {
      if (file.delivery.kind !== 'localFile') throw notFound();
      return await sharp(file.delivery.absolutePath, { limitInputPixels: 100_000_000 })
        .rotate()
        .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 70 })
        .toBuffer()
        .catch(() => { throw notFound(); });
    },
  };
}
