import { isNotNull, isNull } from 'drizzle-orm';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { allocateInitialProductionNumbers } from '../../../client/production-numbers.js';
import type {
  SceneProductionNumberChange,
  SceneProductionNumberListReport,
  SceneProductionNumberRenumberReport,
  SceneProductionNumberReference,
  SceneProductionNumberResolveReport,
} from '../../../client/screenplay/index.js';
import { readProjectRecord } from '../../database/access/project.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import { studioScreenplayResourceKey } from '../../studio-coordination/resource-keys.js';
import { readCanonicalScreenplay } from '../projections/screenplay.js';
import { readScreenplayAggregate } from '../persistence/screenplay.js';
import { projectCanonicalScreenplayStructure } from '../projections/structure.js';
import { renumberAgentScenes } from '../scene-numbering.js';
import { sceneBeatsState, shotPlans } from '../../schema/index.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import { createRandomIdGenerator } from '../../entity-ids.js';
import { ScreenplayIdentityResolver, commitScreenplayMutation } from './screenplay.js';

export async function listSceneProductionNumbers(
  input: RenkuConfigPathOptions & { projectName: string },
): Promise<SceneProductionNumberListReport> {
  const { session } = await openProjectSession(input);
  try {
    return {
      project: projectReference(session),
      sceneNumbers: readCanonicalScreenplay(session).scenes
        .filter((scene) => scene.productionNumber !== undefined)
        .map(toNumberReference),
      resourceKeys: [studioScreenplayResourceKey()],
    };
  } finally {
    session.close();
  }
}

export async function resolveSceneProductionNumber(
  input: RenkuConfigPathOptions & {
    projectName: string;
    productionNumber: string;
  },
): Promise<SceneProductionNumberResolveReport> {
  const { session } = await openProjectSession(input);
  try {
    const scene = readCanonicalScreenplay(session).scenes.find(
      (value) => value.productionNumber === input.productionNumber,
    );
    if (!scene || scene.productionNumber === undefined) {
      throw new ProjectDataError(
        'SCREENPLAY_STRUCTURE_ENTRY_NOT_FOUND',
        `No current Scene has production number ${input.productionNumber}.`,
        { suggestion: 'List current Scene numbers and use an exact value.' },
      );
    }
    return {
      project: projectReference(session),
      scene: toNumberReference(scene),
      resourceKeys: [studioScreenplayResourceKey()],
    };
  } finally {
    session.close();
  }
}

/**
 * Numbers every Scene 1 to N in screenplay order. Scenes that already have
 * production work are reported as warnings and block the change unless forced.
 */
export async function renumberSceneProductionNumbers(
  input: RenkuConfigPathOptions & { projectName: string; force?: boolean },
): Promise<SceneProductionNumberRenumberReport> {
  const { session } = await openProjectSession(input);
  try {
    const project = projectReference(session);
    const screenplay = structuredClone(readScreenplayAggregate(session));
    const ordered = projectCanonicalScreenplayStructure(screenplay).scenes;
    const numbers = allocateInitialProductionNumbers(ordered.length);
    const changes: SceneProductionNumberChange[] = ordered.flatMap((scene, index) =>
      scene.productionNumber === numbers[index]
        ? []
        : [{
          sceneId: scene.id,
          heading: scene.heading,
          ...(scene.productionNumber !== undefined
            ? { previousNumber: scene.productionNumber }
            : {}),
          productionNumber: numbers[index]!,
        }]
    );
    const scenesWithWork = scenesWithProductionWork(session, changes);
    const resourceKeys = [studioScreenplayResourceKey()];
    if (changes.length === 0) {
      return { project, applied: false, changes, warnings: [], resourceKeys };
    }
    if (scenesWithWork.length > 0 && !input.force) {
      return {
        project,
        applied: false,
        changes,
        warnings: [productionWorkWarning(scenesWithWork, false)],
        resourceKeys,
      };
    }
    const warnings = scenesWithWork.length > 0
      ? [productionWorkWarning(scenesWithWork, true)]
      : [];
    const report = commitScreenplayMutation({
      session,
      screenplay,
      resolver: new ScreenplayIdentityResolver(createRandomIdGenerator(), screenplay),
      sourceCommand: 'screenplay.scene-number.renumber',
      summary: 'Renumber Scenes in screenplay order',
      prepareTransaction: (txSession, nextScreenplay, now) => {
        renumberAgentScenes({ session: txSession, screenplay: nextScreenplay, now });
      },
    });
    return {
      project,
      applied: true,
      changes,
      warnings,
      screenplayRevisionId: report.screenplayRevisionId,
      resourceKeys,
    };
  } finally {
    session.close();
  }
}

interface SceneWithProductionWork {
  change: SceneProductionNumberChange;
  work: string[];
}

function scenesWithProductionWork(
  session: DatabaseSession,
  changes: SceneProductionNumberChange[],
): SceneWithProductionWork[] {
  const withBeats = new Set(session.db.select({ sceneId: sceneBeatsState.sceneId })
    .from(sceneBeatsState)
    .where(isNotNull(sceneBeatsState.activeRevisionId))
    .all()
    .map((row) => row.sceneId));
  const withShotPlans = new Set(session.db.select({ sceneId: shotPlans.sceneId })
    .from(shotPlans)
    .where(isNull(shotPlans.discardedAt))
    .all()
    .map((row) => row.sceneId));
  return changes.flatMap((change) => {
    const work = [
      ...(withBeats.has(change.sceneId) ? ['Scene Beats'] : []),
      ...(withShotPlans.has(change.sceneId) ? ['Shot Plans'] : []),
    ];
    return work.length === 0 ? [] : [{ change, work }];
  });
}

/** One warning for the whole renumber: it is all or nothing. */
function productionWorkWarning(
  scenes: SceneWithProductionWork[],
  applied: boolean,
): DiagnosticIssue {
  const list = scenes.map(({ change, work }) =>
    `Scene ${change.previousNumber ?? '(unnumbered)'} (${change.heading}) has ${work.join(' and ')} and becomes Scene ${change.productionNumber}`
  ).join('; ');
  return {
    code: 'SCREENPLAY_SCENE_RENUMBER_HAS_PRODUCTION_WORK',
    severity: 'warning',
    location: { path: ['screenplay', 'scenes'] },
    message: applied
      ? `All Scenes were renumbered, including ${scenes.length} with production work: ${list}.`
      : `Nothing was renumbered. ${scenes.length} Scene(s) that would change already have production work: ${list}.`,
    suggestion: applied
      ? 'The work stays attached to each Scene. Restore the previous Screenplay revision to put the old numbers back.'
      : 'The work stays attached to each Scene, but anyone using the old numbers will find a different Scene. Ask the user before running again with --force.',
  };
}

function toNumberReference(scene: {
  id: string;
  productionNumber?: string;
  heading: string;
  title?: string;
}): SceneProductionNumberReference {
  return {
    productionNumber: scene.productionNumber!,
    sceneId: scene.id,
    heading: scene.heading,
    ...(scene.title ? { title: scene.title } : {}),
  };
}

function projectReference(
  session: Parameters<typeof readProjectRecord>[0],
): { id: string; projectName: string } {
  const project = readProjectRecord(session);
  if (!project) {
    throw new ProjectDataError(
      'PROJECT_DATA021',
      `Project database has no project row: ${session.databasePath}.`,
    );
  }
  return { id: project.id, projectName: project.projectName };
}
