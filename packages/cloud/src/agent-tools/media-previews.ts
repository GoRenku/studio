import { StructuredError } from '@gorenku/studio-diagnostics';
import { fileBlobMissing } from '../files/file-store-errors.js';

/** Previews are at most this many pixels on their long edge, and never larger than the original. */
export const PREVIEW_LONG_EDGE = 1024;

/** What enabling image previews takes on Cloudflare, named in every preview failure. */
const IMAGES_SETUP = 'Enable Cloudflare Images on the account (Images, then Transformations; the binding needs no zone), and deploy Renku Cloud with the Images binding named IMAGES ("images": { "binding": "IMAGES" } in wrangler.jsonc).';

/** A preview the agent sees: JPEG bytes as base64. */
export interface Preview {
  data: string;
  mimeType: string;
}

/** The Worker's Images binding; a deploy without it leaves it undefined. */
export interface PreviewBindings {
  IMAGES?: ImagesBinding;
}

/** A stored image to transform: its Project path, for messages, and its blob. */
export interface StoredImage {
  path: string;
  blobKey: string;
}

/** The Images binding, or the error renku_view and the panels' reference thumbnails give on a deploy without it. */
function requireImages(bindings: PreviewBindings): ImagesBinding {
  if (!bindings.IMAGES) {
    throw new StructuredError({
      code: 'CLOUD_VIEW_IMAGES_UNAVAILABLE',
      message: 'Renku Cloud cannot preview images: this deploy has no Cloudflare Images binding.',
      suggestion: IMAGES_SETUP,
    });
  }
  return bindings.IMAGES;
}

function imagesFailed(image: StoredImage, error: unknown): StructuredError {
  const code = (error as { code?: unknown } | null)?.code;
  return new StructuredError({
    code: 'CLOUD_VIEW_PREVIEW_FAILED',
    message: `Cloudflare Images could not preview ${image.path}${typeof code === 'number' ? ` (error ${code})` : ''}: ${error instanceof Error ? error.message : String(error)}`,
    suggestion: `If the account has not enabled it: ${IMAGES_SETUP}`,
  });
}

async function blobStream(bucket: R2Bucket, image: StoredImage): Promise<ReadableStream<Uint8Array>> {
  const stored = await bucket.get(image.blobKey);
  if (!stored) throw fileBlobMissing(image.path, image.blobKey);
  return stored.body as ReadableStream<Uint8Array>;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/** A stored image resized by Cloudflare Images, read from R2 by its blob key. */
export async function transformStoredImage(input: {
  bucket: R2Bucket;
  bindings: PreviewBindings;
  image: StoredImage;
  transform: ImageTransform;
  output: ImageOutputOptions;
}): Promise<{ bytes: Uint8Array; contentType: string }> {
  const images = requireImages(input.bindings);
  try {
    const result = await images.input(await blobStream(input.bucket, input.image)).transform(input.transform).output(input.output);
    return { bytes: new Uint8Array(await new Response(result.image()).arrayBuffer()), contentType: result.contentType() };
  } catch (error) {
    if (error instanceof StructuredError) throw error;
    throw imagesFailed(input.image, error);
  }
}

/** An image resized for the agent by Cloudflare Images, as JPEG. */
export async function imagePreview(input: { bucket: R2Bucket; bindings: PreviewBindings; image: StoredImage }): Promise<Preview> {
  const { bytes, contentType } = await transformStoredImage({
    ...input,
    transform: { width: PREVIEW_LONG_EDGE, height: PREVIEW_LONG_EDGE, fit: 'scale-down' },
    output: { format: 'image/jpeg', quality: 82 },
  });
  return { data: toBase64(bytes), mimeType: contentType };
}
