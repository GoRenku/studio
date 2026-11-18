import type { FdxExportReplacement } from '@gorenku/studio-core/client';
import { currentCommandFiles } from '../../runtime/command-files.js';
import type { ScreenplayCommandContext } from './index.js';
import {
  notifyScreenplayMutation,
  requiredScreenplayFlag,
  resolveScreenplayProjectName,
  unknownScreenplayCommand,
  writeScreenplayJson,
} from './index.js';

const NEXT_STEP: Record<FdxExportReplacement['state'], string> = {
  pending: 'Nothing is applied yet. The person reviews and applies the update in Studio, from the External screenplay dialog.',
  current: 'This export holds the accepted screenplay already; there is nothing to review.',
};

/**
 * `screenplay fdx update --source <path>`: puts an updated FDX export in
 * place of the project's handoff file, as exporting from Final Draft into
 * the project folder does. The screenplay does not change until the person
 * reviews and applies the update in Studio.
 */
export async function runScreenplayFdxUpdateCommand(
  context: ScreenplayCommandContext,
): Promise<number> {
  const [, action, ...rest] = context.input;
  if (action !== 'update' || rest.length > 0) {
    throw unknownScreenplayCommand(['fdx', ...context.input.slice(1)].join(' '));
  }
  const replacement = await context.service.replaceFdxExportFile({
    projectName: await resolveScreenplayProjectName(context),
    homeDir: context.homeDir,
    ...currentCommandFiles().source(requiredScreenplayFlag(context.flags.source, '--source')),
  });
  // Open Studio tabs check the update status again when the export changes.
  await notifyScreenplayMutation(context, replacement, 'screenplay fdx update');
  if (context.json) {
    writeScreenplayJson(context.io, { ...replacement, nextStep: NEXT_STEP[replacement.state] });
  } else {
    context.io.stdout.log(`Placed the FDX export at ${replacement.exportPath}`);
    context.io.stdout.log(`SHA-256: ${replacement.sourceSha256}`);
    context.io.stdout.log(NEXT_STEP[replacement.state]);
  }
  return 0;
}
