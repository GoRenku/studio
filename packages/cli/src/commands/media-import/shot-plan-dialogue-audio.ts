import { parseDialogueTurnRangeText } from '@gorenku/studio-core/server';
import type { MediaImportCommandInput } from './command.js';
import { importGenerationMedia } from './generic.js';

export function importShotPlanDialogueAudio(input: MediaImportCommandInput & {
  purpose: 'shot-plan.dialogue-audio';
}) {
  return importGenerationMedia({
    ...input,
    turnRange: parseDialogueTurnRangeText(input.flags.turns),
  });
}
