import { StructuredError } from '@gorenku/studio-diagnostics';
import { fileBlobMissing } from '../files/file-store-errors.js';
import type { ViewSource } from '../project-object/project-file-links.js';

/** Previews are at most this many pixels on their long edge, and never larger than the original. */
export const PREVIEW_LONG_EDGE = 1024;

/** What enabling previews takes on Cloudflare, named in every preview failure. */
const IMAGES_SETUP = 'Enable Cloudflare Images on the account (Images, then Transformations; the binding needs no zone), and deploy Renku Cloud with the Images binding named IMAGES ("images": { "binding": "IMAGES" } in wrangler.jsonc).';
const MEDIA_SETUP = 'Enable Media Transformations on the account (Stream, then Transformations), and deploy Renku Cloud with the Media binding named MEDIA ("media": { "binding": "MEDIA" } in wrangler.jsonc). Until then, download the video with renku_download and take frames on your computer with ffmpeg.';

/** A preview the agent sees: JPEG bytes as base64. */
export interface Preview {
  data: string;
  mimeType: string;
}

/** The Worker's preview bindings; a deploy without one leaves it undefined. */
export interface PreviewBindings {
  IMAGES?: ImagesBinding;
  MEDIA?: MediaBinding;
}

function previewUnavailable(code: string, message: string, suggestion: string): StructuredError {
  return new StructuredError({ code, message, suggestion });
}

function previewFailed(source: ViewSource, service: string, error: unknown, setup: string): StructuredError {
  const code = (error as { code?: unknown } | null)?.code;
  return new StructuredError({
    code: 'CLOUD_VIEW_PREVIEW_FAILED',
    message: `${service} could not preview ${source.path}${typeof code === 'number' ? ` (error ${code})` : ''}: ${error instanceof Error ? error.message : String(error)}`,
    suggestion: `If the account has not enabled it: ${setup}`,
  });
}

async function blobStream(bucket: R2Bucket, source: ViewSource): Promise<ReadableStream<Uint8Array>> {
  const stored = await bucket.get(source.blobKey);
  if (!stored) throw fileBlobMissing(source.path, source.blobKey);
  return stored.body as ReadableStream<Uint8Array>;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/** An image resized for the agent by Cloudflare Images, as JPEG. */
export async function imagePreview(input: { bucket: R2Bucket; bindings: PreviewBindings; source: ViewSource }): Promise<Preview> {
  const images = input.bindings.IMAGES;
  if (!images) {
    throw previewUnavailable('CLOUD_VIEW_IMAGES_UNAVAILABLE', 'Renku Cloud cannot preview images: this deploy has no Cloudflare Images binding.', IMAGES_SETUP);
  }
  try {
    const result = await images
      .input(await blobStream(input.bucket, input.source))
      .transform({ width: PREVIEW_LONG_EDGE, height: PREVIEW_LONG_EDGE, fit: 'scale-down' })
      .output({ format: 'image/jpeg', quality: 82 });
    return { data: toBase64(new Uint8Array(await new Response(result.image()).arrayBuffer())), mimeType: result.contentType() };
  } catch (error) {
    if (error instanceof StructuredError) throw error;
    throw previewFailed(input.source, 'Cloudflare Images', error, IMAGES_SETUP);
  }
}

/** One frame of a video at `seconds`, taken and resized by Cloudflare Media Transformations, as JPEG. */
export async function videoFramePreview(input: { bucket: R2Bucket; bindings: PreviewBindings; source: ViewSource; seconds: number }): Promise<Preview> {
  const media = input.bindings.MEDIA;
  if (!media) {
    throw previewUnavailable('CLOUD_VIEW_MEDIA_UNAVAILABLE', 'Renku Cloud cannot take video frames: this deploy has no Cloudflare Media Transformations binding.', MEDIA_SETUP);
  }
  try {
    const result = media
      .input(await blobStream(input.bucket, input.source))
      .transform({ width: PREVIEW_LONG_EDGE, height: PREVIEW_LONG_EDGE, fit: 'scale-down' })
      .output({ mode: 'frame', time: `${input.seconds}s`, format: 'jpg' });
    return { data: toBase64(new Uint8Array(await new Response(await result.media()).arrayBuffer())), mimeType: await result.contentType() };
  } catch (error) {
    if (error instanceof StructuredError) throw error;
    throw previewFailed(input.source, 'Cloudflare Media Transformations', error, MEDIA_SETUP);
  }
}
