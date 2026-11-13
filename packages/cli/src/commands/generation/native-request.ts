import { resolveReviewMediaReferences, type ProviderInputLinkIssuer } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { MediaEngine, NativeProviderRequest } from '@gorenku/studio-engines';
import { createProviderInputLinkIssuer } from '../../runtime-composition/provider-input-links.js';
import type { GenerationCommandInput } from './command.js';
import { createCatalogContext } from './engine-context.js';
import { throwEngineError } from './engine-errors.js';
import { writeGenerationJsonOutput } from './json-output.js';
import { createRenkuMediaEngine } from './provider-registry.js';
import { loadGenerationRequest } from './request-file.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

interface ApprovedReview {
  file: string;
  expectedRequestSha256: string;
}

interface NativeRequestResult {
  review: string;
  provider: string;
  model: string;
  request: NativeProviderRequest;
}

/**
 * The exact provider request for each approved review, in the order the
 * reviews are given; each `--file` pairs with the `--expected-request-sha256`
 * at the same place. Media references become links the provider can fetch.
 */
export async function buildGenerationNativeRequests(input: GenerationCommandInput) {
  const reviews = pairApprovedReviews(input.flags.file, input.flags.expectedRequestSha256);
  const issuer = input.runtime.providerInputLinks === undefined ? createProviderInputLinkIssuer() : input.runtime.providerInputLinks;
  const engine = input.runtime.mediaEngine ?? createRenkuMediaEngine();
  const results: NativeRequestResult[] = [];
  for (const review of reviews) {
    results.push(await buildNativeRequest(input, engine, issuer, review));
  }
  if (!input.flags.output) {
    return { results };
  }
  return {
    outputPath: await writeGenerationJsonOutput(input.flags.output, { results }, 'generation native-request'),
    results: results.map(({ review, provider, model }) => ({ review, provider, model })),
  };
}

async function buildNativeRequest(
  input: GenerationCommandInput,
  engine: MediaEngine,
  issuer: ProviderInputLinkIssuer | null,
  review: ApprovedReview,
): Promise<NativeRequestResult> {
  const loaded = await loadGenerationRequest({
    file: review.file,
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    projectDataService: input.runtime.projectDataService,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
    expectedRequestSha256: review.expectedRequestSha256,
  });
  const { provider, model, prompt } = loaded.document;
  const request = await resolveReviewMediaReferences({ document: loaded.document, projectFolder: loaded.projectFolder, issuer });
  const controller = new AbortController();
  try {
    const native = await engine.buildNativeRequest(provider, { model, input: request, prompt }, await (input.runtime.createCatalogContext ?? createCatalogContext)({
      provider,
      providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
      homeDir: input.runtime.homeDir,
      signal: controller.signal,
    }));
    return { review: review.file, provider, model, request: native };
  } catch (error) {
    throwEngineError(error);
  }
}

function pairApprovedReviews(files: string | string[] | undefined, hashes: string[] | undefined): ApprovedReview[] {
  const reviews = files === undefined ? [] : [files].flat();
  const expected = hashes ?? [];
  if (reviews.length === 0 || reviews.length !== expected.length) {
    throw new StructuredError({
      code: 'CLI_NATIVE_REQUEST_REVIEWS_UNPAIRED',
      message: `generation native-request takes each approved review with its hash: ${reviews.length} --file and ${expected.length} --expected-request-sha256 given.`,
      suggestion: 'Pass --file <review> --expected-request-sha256 <requestSha256> once per review, in the same order.',
    });
  }
  return reviews.map((file, index) => ({ file, expectedRequestSha256: expected[index]! }));
}
