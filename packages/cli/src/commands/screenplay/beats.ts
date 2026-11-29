import type {
  SceneBeatsInput,
  SceneBeatsOperationsInput,
} from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { singleCommandFlagValue } from '../../arguments.js';
import { readScreenplayJsonInput } from './authoring.js';
import type { ScreenplayCommandContext } from './index.js';
import {
  notifyScreenplayMutation,
  requiredScreenplayFlag,
  unknownScreenplayCommand,
  writeScreenplayJson,
} from './index.js';

export async function runScreenplayBeatsCommand(context: ScreenplayCommandContext): Promise<number> {
  const [, nested, id] = context.input;
  const project = { homeDir: context.homeDir, projectName: context.flags.project };
  const sceneIds = context.flags.scene ?? [];

  if (nested === 'context') {
    writeScreenplayJson(context.io, sceneIds.length > 1
      ? await context.service.readSceneBeatsContexts({
          ...project,
          sceneIds,
          includeVisualReferences: context.flags.includeVisualReferences,
        })
      : await context.service.readSceneBeatsContext({
          ...project,
          sceneId: requiredScreenplayFlag(sceneIds[0], '--scene'),
          includeVisualReferences: context.flags.includeVisualReferences,
        }));
    return 0;
  }
  if (nested === 'list') {
    writeScreenplayJson(context.io, await context.service.listSceneBeatsRevisions({
      ...project,
      sceneId: requiredScreenplayFlag(singleCommandFlagValue(sceneIds, '--scene'), '--scene'),
    }));
    return 0;
  }
  if (nested === 'show') {
    writeScreenplayJson(context.io, await context.service.readSceneBeatsRevision({
      ...project,
      active: context.flags.active,
      sceneId: singleCommandFlagValue(sceneIds, '--scene'),
      revisionId: context.flags.revision,
    }));
    return 0;
  }
  if (nested === 'storyboard' && id === 'status') {
    writeScreenplayJson(context.io, await readStoryboardStatus(context, project, sceneIds));
    return 0;
  }
  if (nested === 'validate' || nested === 'create' || nested === 'reset') {
    const filePath = requiredScreenplayFlag(context.flags.file, '--file');
    const document = await readScreenplayJsonInput(filePath) as SceneBeatsInput;
    const commandInput = {
      ...project,
      document,
      filePath: filePath !== '-' ? filePath : undefined,
    };
    let report;
    if (nested === 'validate') {
      report = await context.service.validateSceneBeats(commandInput);
    } else if (nested === 'create') {
      report = await context.service.createSceneBeatsRevision(commandInput);
    } else {
      report = await context.service.resetSceneBeats(commandInput);
    }
    if (nested !== 'validate') {
      await notifyScreenplayMutation(context, report, `screenplay beats ${nested}`);
    }
    writeScreenplayJson(context.io, report);
    return 0;
  }
  if (nested === 'validate-operations' || nested === 'apply') {
    const filePath = requiredScreenplayFlag(context.flags.file, '--file');
    const document = await readScreenplayJsonInput(filePath) as SceneBeatsOperationsInput;
    const report = nested === 'validate-operations'
      ? await context.service.validateSceneBeatsOperations({
          ...project,
          document,
          filePath: filePath !== '-' ? filePath : undefined,
        })
      : await context.service.applySceneBeatsOperations({
          ...project,
          document,
          filePath: filePath !== '-' ? filePath : undefined,
          dryRun: context.flags.dryRun,
        });
    if (nested === 'apply' && !context.flags.dryRun) {
      await notifyScreenplayMutation(context, report, 'screenplay beats apply');
    }
    writeScreenplayJson(context.io, report);
    return 0;
  }
  if (nested === 'set-active') {
    const report = await context.service.setActiveSceneBeatsRevision({
      ...project,
      sceneId: requiredScreenplayFlag(singleCommandFlagValue(sceneIds, '--scene'), '--scene'),
      revisionId: requiredScreenplayFlag(context.flags.revision, '--revision'),
    });
    await notifyScreenplayMutation(context, report, 'screenplay beats set-active');
    writeScreenplayJson(context.io, report);
    return 0;
  }
  throw unknownScreenplayCommand(nested);
}

/**
 * One `--scene` answers with its status, at `--revision` or its active
 * revision; several answer `{scenes: [...]}`, each at its active revision.
 */
async function readStoryboardStatus(
  context: ScreenplayCommandContext,
  project: { homeDir?: string; projectName?: string },
  sceneIds: string[],
) {
  if (context.flags.revision !== undefined) {
    if (sceneIds.length > 1) {
      throw new StructuredError({
        code: 'CLI_STORYBOARD_STATUS_REVISION_INVALID',
        message: '--revision names one Scene\'s Scene Beats revision; with several --scene, each Scene uses its active revision.',
        suggestion: 'Drop --revision, or pass one --scene with it.',
      });
    }
    return context.service.readSceneStoryboardStatus({
      ...project,
      sceneId: requiredScreenplayFlag(sceneIds[0], '--scene'),
      sceneBeatsRevisionId: context.flags.revision,
    });
  }
  const report = await context.service.readSceneStoryboardStatuses({
    ...project,
    sceneIds: [requiredScreenplayFlag(sceneIds[0], '--scene'), ...sceneIds.slice(1)],
  });
  return sceneIds.length === 1 ? report.scenes[0] : report;
}
