import type { GenerationCostEstimate, JsonValue } from '@gorenku/studio-core/client';
import { readMediaGenerationReview, type ProviderCatalog } from '@gorenku/studio-core/server';
import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import type { GenerationReviewEstimateInput } from './client.js';
import { reviewError } from './diagnostics.js';
import type { GenerationReviewState } from './generation-review-state.js';
import { assertReviewSources } from './generation-review-sources.js';
import { removeJsonPointer, writeJsonPointer } from './native-request-controls/json-pointer.js';
import { nativeRequestControlList, nativeRequestValuesIssues } from './native-request-controls/validation.js';

/**
 * Estimates one native request, or one output of a route at its defaults,
 * including host plan routes. The CLI composition root injects the
 * implementation; Codex never imports Engines and never reads prices.
 */
export interface GenerationCostEstimator {
  estimate(input: {
    homeDir?: string;
    provider: string;
    model: string;
    /** Omitted to price one output of the route at its defaults. */
    request?: JsonValue;
    /** With no request: native fields set over the route's defaults, such as a detail level's output size. */
    fields?: Record<string, JsonValue>;
    /** Null when estimating a route at its defaults rather than a request file. */
    requestSha256: string | null;
  }): Promise<GenerationCostEstimate>;
}

/** Re-estimates one review request with the panel's edited native control values. */
export async function estimateReviewDraft(
  state: GenerationReviewState,
  input: GenerationReviewEstimateInput,
  estimator: GenerationCostEstimator,
  providerCatalog: ProviderCatalog,
  homeDir?: string,
): Promise<GenerationCostEstimate> {
  const review = state.read(input.reviewId);
  const binding = state.binding(input.reviewId);
  const index = review.requests.findIndex((request) => request.requestId === input.requestId);
  const request = review.requests[index];
  if (!request) throw reviewError('CODEX_REVIEW_INVALID', 'Estimate a request that belongs to this review.');
  const issues = nativeRequestValuesIssues(request.controls, input.values, (path, message) => createDiagnosticError('CODEX_REVIEW_INVALID', message, { path: path.map(String) }), providerCatalog, ['values']);
  if (issues.length > 0) throw new StructuredError({ code: 'CODEX_REVIEW_INVALID', message: 'The estimated values are invalid.', issues });
  const source = binding.sources[index]!;
  await assertReviewSources(binding, providerCatalog, homeDir);
  const read = await readMediaGenerationReview({ projectName: binding.project, homeDir, documentPath: source.reviewFile, expectedRequestSha256: source.requestSha256, providerCatalog });
  const omitted = nativeRequestControlList(request.controls)
    .filter((control) => !Object.hasOwn(input.values, control.key))
    .reduce((native, control) => removeJsonPointer(native, control.key), read.document.request);
  const edited = Object.entries(input.values).reduce((native, [pointer, value]) => writeJsonPointer(native, pointer, value), omitted);
  return estimator.estimate({ homeDir, provider: read.document.provider, model: read.document.model, request: edited, requestSha256: source.requestSha256 });
}
