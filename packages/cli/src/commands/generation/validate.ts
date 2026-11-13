import { createRenkuMediaEngine } from './provider-registry.js';
import { createCatalogContext } from './engine-context.js';
import { loadGenerationRequest } from './request-file.js';
import { throwEngineError } from './engine-errors.js';
import type { GenerationCommandInput } from './command.js';
import { answerEachGenerationRequest, requestFileFlagValues } from './request-file-answers.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

/** One `--file` answers its validation; several answer `{results: [...]}`, in the order given. */
export async function validateGenerationRequest(input: GenerationCommandInput) {
  const files = requestFileFlagValues(input.flags.file);
  if (files.length === 1) {
    return validateGenerationFile(input, files[0]!);
  }
  return {
    results: await answerEachGenerationRequest(files, async (file) => ({
      review: file,
      ...await validateGenerationFile(input, file),
    })),
  };
}

async function validateGenerationFile(input: GenerationCommandInput, file: string) {
  const loaded = await loadGenerationRequest({
    file,
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    projectDataService: input.runtime.projectDataService,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
  });
  return validateLoadedGenerationRequest(input, loaded);
}

export async function validateLoadedGenerationRequest(
  input: GenerationCommandInput,
  loaded: Awaited<ReturnType<typeof loadGenerationRequest>>,
) {
  const controller = new AbortController();
  try {
    await (input.runtime.mediaEngine ?? createRenkuMediaEngine()).validate(
      loaded.document.provider,
      loaded.providerRequest,
      await (input.runtime.createCatalogContext ?? createCatalogContext)({
        provider: loaded.document.provider,
        providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
        homeDir: input.runtime.homeDir,
        signal: controller.signal,
      }),
    );
  } catch (error) {
    throwEngineError(error);
  }
  return {
    valid: true,
    provider: loaded.document.provider,
    model: loaded.document.model,
    mediaKind: loaded.document.mediaKind,
    requestSha256: loaded.requestSha256,
  };
}
