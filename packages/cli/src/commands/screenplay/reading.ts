import { StructuredError } from '@gorenku/studio-diagnostics';
import { singleCommandFlagValue } from '../../arguments.js';
import type { ScreenplayCommandContext } from './index.js';
import { requiredScreenplayFlag, resolveScreenplayProjectName, unknownScreenplayCommand, writeScreenplayJson } from './index.js';

export async function runScreenplayReadingCommand(context: ScreenplayCommandContext): Promise<number> {
  const [subcommand, nested, id] = context.input;
  const project = {
    homeDir: context.homeDir,
    projectName: await resolveScreenplayProjectName(context),
  };

  if (subcommand === 'status') {
    writeScreenplayJson(context.io, await context.service.readScreenplayStatus(project));
    return 0;
  }
  if (subcommand === 'show' && context.flags.text) {
    const report = await context.service.readScreenplayText({
      ...project,
      scenes: context.flags.scenes,
      character: context.flags.character,
      outline: context.flags.outline,
    });
    if (context.json) {
      writeScreenplayJson(context.io, report);
    } else {
      context.io.stdout.log(report.text);
    }
    return 0;
  }
  if (subcommand === 'show') {
    assertNoTextSelection(context);
    const resource = await context.service.readScreenplayStructure(project);
    writeScreenplayJson(context.io, resource.screenplay);
    return 0;
  }
  if (subcommand === 'structure') {
    writeScreenplayJson(context.io, await context.service.readScreenplayStructure(project));
    return 0;
  }
  if (subcommand === 'section' && nested === 'show') {
    writeScreenplayJson(context.io, await context.service.readScreenplaySection({
      ...project,
      sectionId: requiredScreenplayFlag(id, 'section ID'),
    }));
    return 0;
  }
  if (subcommand === 'scene' && nested === 'show') {
    writeScreenplayJson(context.io, await context.service.readScreenplayScene({
      ...project,
      sceneId: requiredScreenplayFlag(id ?? singleCommandFlagValue(context.flags.scene, '--scene'), 'scene ID'),
    }));
    return 0;
  }
  throw unknownScreenplayCommand(subcommand);
}

/** --scenes, --character and --outline choose what `screenplay show --text` prints. */
function assertNoTextSelection(context: ScreenplayCommandContext): void {
  if (context.flags.scenes === undefined && context.flags.character === undefined && !context.flags.outline) {
    return;
  }
  throw new StructuredError({
    code: 'CLI_SCREENPLAY_TEXT_FLAGS_INVALID',
    message: '--scenes, --character and --outline need --text.',
    suggestion: 'Run renku screenplay show --text with them, or drop them for the JSON screenplay.',
  });
}
