import {
  MEDIA_GENERATION_CONTEXT_SECTIONS,
  type MediaGenerationContextListReport,
  type MediaGenerationContextSectionName,
  type MediaGenerationContextSlice,
} from '@gorenku/studio-core/client';
import { parseMediaGenerationContextSectionNames, parseMediaTargetText } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { parseGenerationPurpose } from '../media-purpose.js';
import { requiredFlag } from '../structured-command.js';
import type { GenerationCommandInput } from './command.js';

/** `--list-sections`: each section's name and the report keys it keeps beside the envelope. */
export interface GenerationContextSectionList {
  sections: { name: MediaGenerationContextSectionName; reportKeys: readonly string[] }[];
}

export type GenerationContextAnswer =
  | MediaGenerationContextSlice
  | MediaGenerationContextListReport
  | GenerationContextSectionList;

/**
 * One `--target` answers its context; several answer `{contexts: [...]}`, in
 * the order given. `--section` keeps the envelope and those sections only.
 */
export async function showGenerationContext(input: GenerationCommandInput): Promise<GenerationContextAnswer> {
  if (input.flags.listSections) {
    return listGenerationContextSections(input);
  }
  const purpose = parseGenerationPurpose(requiredFlag(input.flags.purpose, '--purpose'));
  const targetTexts = input.flags.target ?? [];
  const targets = [requiredFlag(targetTexts[0], '--target'), ...targetTexts.slice(1)]
    .map((text) => parseMediaTargetText(purpose, text));
  const beatIds = flagValues(input.flags.beat);
  const report = await input.runtime.projectDataService.readMediaGenerationContexts({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    purpose,
    targets,
    ...(input.flags.section ? { sections: parseMediaGenerationContextSectionNames(input.flags.section) } : {}),
    ...(purpose === 'scene.storyboard-sheet'
      ? {
          sceneStoryboardScope: {
            ...(input.flags.revision
              ? { sceneBeatsRevisionId: input.flags.revision }
              : {}),
            beatIds,
          },
        }
      : {}),
  });
  return targets.length === 1 ? report.contexts[0]! : report;
}

function listGenerationContextSections(input: GenerationCommandInput): GenerationContextSectionList {
  const { purpose, target, section, revision, beat } = input.flags;
  if (purpose !== undefined || target !== undefined || section !== undefined || revision !== undefined || beat !== undefined) {
    throw new StructuredError({
      code: 'CLI001',
      message: '--list-sections takes no other generation context flag.',
      suggestion: 'Run generation context --list-sections alone, then read a context with --purpose, --target and --section.',
    });
  }
  return {
    sections: Object.entries(MEDIA_GENERATION_CONTEXT_SECTIONS).map(([name, reportKeys]) => ({
      name: name as MediaGenerationContextSectionName,
      reportKeys,
    })),
  };
}

function flagValues(value: string | string[] | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}
