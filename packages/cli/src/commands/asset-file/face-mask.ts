import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import { createProjectDataService } from '@gorenku/studio-core/server';
import type { RunAssetFileCommandOptions } from './types.js';
import { requiredFlag } from './parsing.js';

const FACE_MASK_ACTIONS: Record<string, (options: RunAssetFileCommandOptions) => Promise<number>> = {
  show: showFaceMaskedReference,
  import: importFaceMaskedReference,
};

export async function runFaceMaskCommand(options: RunAssetFileCommandOptions): Promise<number> {
  const [, action] = options.input;
  const run = action === undefined ? undefined : FACE_MASK_ACTIONS[action];
  if (!run) {
    throw new StructuredError({
      code: 'CLI_FACE_MASK_COMMAND_UNKNOWN',
      message: 'Unknown face-mask command. Usage: renku asset face-mask show|import ...',
      issues: [
        createDiagnosticError(
          'CLI_FACE_MASK_COMMAND_UNKNOWN',
          'Unknown face-mask command.',
          { path: ['asset', 'face-mask'], context: 'renku CLI arguments' },
          'Use renku asset face-mask show or renku asset face-mask import.'
        ),
      ],
    });
  }
  return run(options);
}

async function showFaceMaskedReference(options: RunAssetFileCommandOptions): Promise<number> {
  const reference = await createProjectDataService().showFaceMaskedReference({
    projectName: requiredFlag(options, 'project'),
    assetFileId: requiredFlag(options, 'assetFile'),
    homeDir: options.homeDir,
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(reference, null, 2));
    return 0;
  }
  options.io.stdout.log(
    `${reference.exists ? 'Face-masked copy' : 'No face-masked copy yet'}: ${reference.faceMaskedProjectRelativePath}`
  );
  return 0;
}

async function importFaceMaskedReference(options: RunAssetFileCommandOptions): Promise<number> {
  const report = await createProjectDataService().importFaceMaskedReference({
    projectName: requiredFlag(options, 'project'),
    assetFileId: requiredFlag(options, 'assetFile'),
    sourceProjectRelativePath: requiredFlag(options, 'file'),
    replace: options.flags.replace === true,
    homeDir: options.homeDir,
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(report, null, 2));
    return 0;
  }
  options.io.stdout.log(
    `${report.replaced ? 'Replaced' : 'Imported'} face-masked copy: ${report.faceMaskedProjectRelativePath}`
  );
  return 0;
}
