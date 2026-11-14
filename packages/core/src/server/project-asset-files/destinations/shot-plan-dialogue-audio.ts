import type { ProjectRelativePath } from '../../../client/index.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import { requireShotPlanStorageContext } from './shot-plan.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

export function resolveShotPlanDialogueAudioDestinationFile(
  input: DestinationFileInput<'shotPlan.dialogueAudio'>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveShotPlanDialogueAudioDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: dialogueAudioFileStem(input.destination),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveShotPlanDialogueAudioDestinationRoot(
  input: DestinationRootInput<'shotPlan.dialogueAudio'>
): ProjectRelativePath {
  const shotPlan = requireShotPlanStorageContext(input.session, input.destination.shotPlanId);
  return joinProjectRelativePath(shotPlan.root, 'dialogues');
}

export function resolveShotPlanDialogueAudioDestinationOutputNames(
  input: DestinationOutputNamesInput<'shotPlan.dialogueAudio'>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveShotPlanDialogueAudioDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: dialogueAudioFileStem(input.destination),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function dialogueAudioFileStem(input: { turnStartNumber: number; turnEndNumber: number }): string {
  const start = String(input.turnStartNumber).padStart(2, '0');
  const end = String(input.turnEndNumber).padStart(2, '0');
  return input.turnStartNumber === input.turnEndNumber
    ? `turn-${start}`
    : `turns-${start}-${end}`;
}
