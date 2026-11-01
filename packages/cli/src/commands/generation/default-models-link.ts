import { linkDefaultModelList } from '@gorenku/studio-core/server';
import type { GenerationCommandInput } from './command.js';
import { requiredFlag } from '../structured-command.js';

export async function linkGenerationDefaultModels(input: GenerationCommandInput) {
  const file = Array.isArray(input.flags.file) ? input.flags.file.at(-1) : input.flags.file;
  const report = await linkDefaultModelList({
    file: requiredFlag(file, '--file'),
    homeDir: input.runtime.homeDir,
  });
  return { file: report.file, changed: report.changed };
}
