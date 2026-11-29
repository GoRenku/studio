import { readMediaGenerationReferenceProjectFile } from '@gorenku/studio-core/server';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import { GenerationReviewState } from './generation-review-state.js';
import { panelMediaResourceResult, type PanelMediaDelivery } from './panel-sessions/media-delivery.js';
import { REFERENCE_THUMBNAIL_EDGE, type ReferenceThumbnails } from './reference-thumbnails.js';
import { reviewError } from './diagnostics.js';

/** Serves a declared review reference in the way the runtime delivers panel media, or its thumbnail as a small inline WebP image. */
export async function readGenerationReference(state: GenerationReviewState, uri: string, media: { delivery: PanelMediaDelivery; thumbnails: ReferenceThumbnails }, homeDir?: string): Promise<ReadResourceResult> {
  const parsed = new URL(uri);
  const [referenceId, variant, ...remaining] = parsed.pathname.slice(1).split('/');
  if (parsed.protocol !== 'renku-reference:' || !referenceId || parsed.search || parsed.hash || remaining.length > 0 || (variant !== undefined && variant !== 'thumbnail')) {
    throw reviewError('CODEX_REFERENCE_UNAVAILABLE', 'This reference resource is not available.');
  }
  const binding = state.binding(parsed.hostname);
  const source = binding.sources.find((source) => source.references.has(referenceId));
  const reference = state.read(parsed.hostname).requests.flatMap((request) => request.preview.references).find((reference) => reference.referenceId === referenceId);
  if (!source || !reference || (variant === 'thumbnail' && reference.kind !== 'image')) throw reviewError('CODEX_REFERENCE_UNAVAILABLE', 'The reference is not declared by this review.');
  const projectRelativePath = source.references.get(referenceId)!;
  const file = await readMediaGenerationReferenceProjectFile({ projectName: binding.project, projectRelativePath, expectedProjectId: binding.projectId, homeDir });
  const unavailable = () => reviewError('CODEX_REFERENCE_UNAVAILABLE', 'The declared reference could not be loaded.');
  const mediaFile = { uri, delivery: file.delivery, mimeType: file.mimeType, projectName: binding.project, projectRelativePath };
  if (variant !== 'thumbnail') return panelMediaResourceResult(mediaFile, await media.delivery.deliver(mediaFile, unavailable));
  const thumbnail = await media.thumbnails.create({ file: mediaFile, maxEdge: REFERENCE_THUMBNAIL_EDGE, notFound: unavailable });
  return { contents: [{ uri, mimeType: 'image/webp', blob: Buffer.from(thumbnail.buffer, thumbnail.byteOffset, thumbnail.byteLength).toString('base64') }] };
}
