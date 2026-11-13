import { randomUUID } from 'node:crypto';
import { createProjectDataService, normalizeReviewDocumentPath, projectMediaGenerationPreview, readMediaGenerationReview, type ProviderCatalog } from '@gorenku/studio-core/server';
import type { GenerationReview, GenerationReviewRequest } from './client.js';
import { validateReviewControls } from './generation-review-contracts.js';
import type { GenerationReviewInput } from './generation-review-schemas.js';
import { GenerationReviewState, preparedRoute, sameRoute, type GenerationReviewSource } from './generation-review-state.js';
import { assertReviewSources } from './generation-review-sources.js';
import { reviewError } from './diagnostics.js';
import type { GenerationCostEstimator } from './generation-review-estimate.js';

export async function openGenerationReview(state: GenerationReviewState, input: GenerationReviewInput, estimator: GenerationCostEstimator, providerCatalog: ProviderCatalog, homeDir?: string): Promise<GenerationReview> {
  validateOpeningInput(input);
  const projectRef = await createProjectDataService().resolveStudioProjectRef({ projectName: input.project, homeDir });
  if (input.reviewId) {
    state.assertRevision(input.reviewId, input.expectedRevision!);
    const binding = state.binding(input.reviewId);
    if (binding.project !== projectRef.name || binding.projectId !== projectRef.id) throw reviewError('CODEX_REVIEW_INVALID', 'This review belongs to another Project.');
    if (input.generationType && input.generationType !== binding.generationType) throw reviewError('CODEX_REVIEW_INVALID', 'A review cannot change its generation type.');
    await assertReviewSources(binding, providerCatalog, homeDir);
  }
  if (input.preparationFailure) return state.preparationFailure(input.reviewId!, input.expectedRevision!, input.preparationFailure);
  const reviewId = input.reviewId ?? randomUUID();
  const previous = input.reviewId ? state.binding(input.reviewId).sources : [];
  const prepared = await Promise.all(input.requests!.map((request, index) => prepareRequest({ reviewId, project: projectRef.name, projectId: projectRef.id, homeDir, request, previous: previous[index], estimator, providerCatalog })));
  const requests = prepared.map((prepared) => prepared.request);
  const sources = prepared.map((prepared) => prepared.source);
  if (new Set(sources.map((source) => source.reviewFile)).size !== sources.length) throw reviewError('CODEX_REVIEW_INVALID', 'Review files must be distinct in an ordered review set.');
  await assertReviewSources({ project: projectRef.name, projectId: projectRef.id, sources }, providerCatalog, homeDir);
  if (input.reviewId) {
    await assertReviewSources(state.binding(reviewId), providerCatalog, homeDir);
    return state.update(reviewId, input.expectedRevision!, projectRef.name, projectRef.id, requests, sources);
  }
  return state.create(reviewId, projectRef.name, projectRef.id, input.generationType!, requests, sources);
}

function validateOpeningInput(input: GenerationReviewInput): void {
  if ((input.requests !== undefined) === (input.preparationFailure !== undefined)) throw reviewError('CODEX_REVIEW_INVALID', 'Supply requests or a preparation failure, exclusively.');
  if (Boolean(input.reviewId) !== (input.expectedRevision !== undefined)) throw reviewError('CODEX_REVIEW_INVALID', 'Existing reviews require their expected revision.');
  if (input.preparationFailure && !input.reviewId) throw reviewError('CODEX_REVIEW_INVALID', 'Preparation failures require an existing review.');
  if (!input.reviewId && !input.generationType) throw reviewError('CODEX_REVIEW_INVALID', 'A new review requires the generation type from generation context.');
}

async function prepareRequest(input: {
  reviewId: string;
  project: string;
  projectId: string;
  homeDir?: string;
  request: NonNullable<GenerationReviewInput['requests']>[number];
  previous?: GenerationReviewSource;
  estimator: GenerationCostEstimator;
  providerCatalog: ProviderCatalog;
}): Promise<{ request: GenerationReviewRequest; source: GenerationReviewSource }> {
  validateReviewControls(input.request.controls, input.providerCatalog);
  const read = await readMediaGenerationReview({ projectName: input.project, homeDir: input.homeDir, documentPath: input.request.reviewFile, providerCatalog: input.providerCatalog });
  if (read.projectRef.id !== input.projectId) throw reviewError('CODEX_REVIEW_STALE', 'The Project changed while preparing the review. Open a fresh review.');
  if (input.request.expectedRequestSha256 && read.requestSha256 !== input.request.expectedRequestSha256) throw reviewError('CODEX_REVIEW_STALE', 'The request changed after validation. Validate the current bytes before opening a review.');
  const route = input.request.routes.find((candidate) => sameRoute(candidate, read.document));
  if (!route) throw reviewError('CODEX_REVIEW_INVALID', 'The prepared route is missing from the declared choices.');
  const estimate = await input.estimator.estimate({ homeDir: input.homeDir, provider: read.document.provider, model: read.document.model, request: read.document.request, requestSha256: read.requestSha256 });
  const preview = await projectMediaGenerationPreview({ projectName: read.projectRef.name, homeDir: input.homeDir, documentPath: input.request.reviewFile, document: read.document, requestSha256: read.requestSha256, estimate, providerCatalog: input.providerCatalog });
  const references = new Map<string, string>();
  const { documentPath: _documentPath, references: localReferences, ...safePreview } = preview;
  const request: GenerationReviewRequest = {
    requestId: input.previous?.requestId ?? randomUUID(),
    requestSha256: read.requestSha256,
    controls: input.request.controls,
    routes: input.request.routes,
    preview: {
      ...safePreview,
      diagnostics: preview.diagnostics.map(({ location, ...issue }) => ({ ...issue, location: { path: location.path } })),
      references: localReferences.map(({ projectRelativePath, browserUrl: _browserUrl, ...reference }) => {
        const referenceId = randomUUID();
        references.set(referenceId, projectRelativePath);
        const resourceUri = `renku-reference://${input.reviewId}/${referenceId}`;
        return { ...reference, referenceId, resourceUri, ...(reference.kind === 'image' ? { thumbnailUri: `${resourceUri}/thumbnail` } : {}) };
      }),
    },
  };
  preparedRoute(request);
  return { request, source: { requestId: request.requestId, reviewFile: normalizeReviewDocumentPath(input.request.reviewFile), requestSha256: read.requestSha256, references } };
}

export function generationReviewResult(review: GenerationReview) {
  return {
    content: [{ type: 'text' as const, text: `Generation review ${review.reviewId}, revision ${review.revision}, ${review.phase}. Wait for the panel response; do not execute in this turn.` }],
    structuredContent: { review },
  };
}
