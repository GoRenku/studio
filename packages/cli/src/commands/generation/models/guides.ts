import { readPersonalModelGuide, writePersonalModelGuide } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { requiredFlag } from '../../structured-command.js';
import type { GenerationCommandInput } from '../command.js';
import { currentCommandFiles } from '../../../runtime/command-files.js';

export async function showGenerationModelGuide(input: GenerationCommandInput) {
  return readPersonalModelGuide({ homeDir: input.runtime.homeDir,
    provider: requiredFlag(input.flags.provider, '--provider'),
    apiId: requiredFlag(input.flags.model, '--model') });
}

export async function writeGenerationModelGuide(input: GenerationCommandInput) {
  const file = requiredFlag(typeof input.flags.file === 'string' ? input.flags.file : undefined, '--file');
  return writePersonalModelGuide({ homeDir: input.runtime.homeDir,
    provider: requiredFlag(input.flags.provider, '--provider'),
    apiId: requiredFlag(input.flags.model, '--model'),
    markdown: await readGuideFile(file) });
}

async function readGuideFile(file: string): Promise<Uint8Array> {
  try {
    return await currentCommandFiles().readBytes(file);
  } catch (error) {
    throw new StructuredError({ code: 'CLI_MEDIA_MODEL_FILE_INVALID',
      message: `Could not read the model guide file: ${file}.`,
      suggestion: error instanceof Error ? error.message : undefined });
  }
}
