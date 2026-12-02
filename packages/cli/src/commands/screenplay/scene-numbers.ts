import type { ScreenplayCommandContext } from './index.js';
import { requiredScreenplayFlag, resolveScreenplayProjectName, unknownScreenplayCommand, writeScreenplayJson } from './index.js';

export async function runScreenplaySceneNumberCommand(context: ScreenplayCommandContext): Promise<number> {
  const [, nested] = context.input;
  if (nested !== 'list' && nested !== 'resolve' && nested !== 'renumber') {
    throw unknownScreenplayCommand(nested);
  }
  if (nested === 'resolve') {
    requiredScreenplayFlag(context.flags.number, '--number');
  }
  const project = {
    homeDir: context.homeDir,
    projectName: await resolveScreenplayProjectName(context),
  };

  if (nested === 'list') {
    writeScreenplayJson(context.io, await context.service.listSceneProductionNumbers(project));
    return 0;
  }
  if (nested === 'resolve') {
    writeScreenplayJson(context.io, await context.service.resolveSceneProductionNumber({
      ...project,
      productionNumber: context.flags.number!,
    }));
    return 0;
  }
  if (nested === 'renumber') {
    const report = await context.service.renumberSceneProductionNumbers({
      ...project,
      force: context.flags.force === true,
    });
    writeScreenplayJson(context.io, report);
    return report.applied || report.warnings.length === 0 ? 0 : 1;
  }
  throw unknownScreenplayCommand(nested);
}
