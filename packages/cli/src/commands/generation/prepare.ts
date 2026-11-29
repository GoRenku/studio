import { projectMediaGenerationPreview } from '@gorenku/studio-core/server';
import type { GenerationCommandInput } from './command.js';
import { loadGenerationRequest } from './request-file.js';
import { validateLoadedGenerationRequest } from './validate.js';
import { deliverGenerationPreviews } from './preview.js';
import { estimateGenerationDocument } from './estimate.js';
import { answerEachGenerationRequest, requestFileFlagValues } from './request-file-answers.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

/**
 * Validates, estimates and previews each `--file`, then delivers every
 * preview to Studio in one notification. One file answers as before; several
 * answer `{results: [...], studio}`, in the order given. When any file fails,
 * no preview is delivered.
 */
export async function prepareGenerationRequest(input: GenerationCommandInput) {
  const files = requestFileFlagValues(input.flags.file);
  const prepared = files.length === 1
    ? [await prepareGenerationFile(input, files[0]!)]
    : await answerEachGenerationRequest(files, (file) => prepareGenerationFile(input, file));
  const delivery = await deliverGenerationPreviews(input.runtime.homeDir, {
    projectRef: prepared[0]!.projectRef,
    previews: prepared.map(({ preview }) => preview),
    source: { kind: 'cli', command: 'generation prepare' },
  });
  if (files.length === 1) {
    return { ...prepared[0]!.answer, studio: { delivery } };
  }
  return {
    results: prepared.map(({ answer }, index) => ({ review: files[index]!, ...answer })),
    studio: { delivery },
  };
}

async function prepareGenerationFile(input: GenerationCommandInput, documentPath: string) {
  const loaded = await loadGenerationRequest({
    file: documentPath,
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    projectDataService: input.runtime.projectDataService,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
  });
  const validation = await validateLoadedGenerationRequest(input, loaded);
  const estimate = await estimateGenerationDocument(input, loaded);
  const preview = await projectMediaGenerationPreview({
    projectName: loaded.projectRef.name,
    homeDir: input.runtime.homeDir,
    documentPath,
    document: loaded.document,
    requestSha256: loaded.requestSha256,
    estimate,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
  });
  return {
    projectRef: loaded.projectRef,
    preview,
    answer: { ...validation, estimate, diagnostics: preview.diagnostics },
  };
}
