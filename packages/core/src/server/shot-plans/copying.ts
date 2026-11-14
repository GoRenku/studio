import { ProjectDataError } from '../project-data-error.js';
import type { CopyShotPlanInput } from '../../client/shot-plans.js';
import {
  insertShotPlanRecord,
  requireShotPlanRecord,
} from '../database/access/shot-plans/plan-records.js';
import {
  insertShotRecords,
  listShotRecords,
} from '../database/access/shot-plans/shot-records.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import {
  createRandomIdGenerator,
  createUniqueIdAllocator,
  type ProjectIdGenerator,
} from '../entity-ids.js';
import { parseStoredShotBrief, parseStoredShotPlanCoverage } from './validation.js';
import { requireScene } from './scene-ownership.js';
import {
  commitProjectAssetFileWriteSet,
  createProjectAssetFileWriteSet,
  rollbackProjectAssetFileWriteSet,
} from '../project-asset-files/index.js';
import { copySelectedShotImage } from './image-copying.js';
import { allocateShotPlanNumber } from './plan-numbering.js';
import { reserveInitialShotNumbers } from './shot-numbering.js';

export function copyShotPlanAuthoring(input: {
  command: CopyShotPlanInput;
  session: DatabaseSession;
  files: ProjectFileStore;
  idGenerator?: ProjectIdGenerator;
  now: string;
}): string {
  const source = requireShotPlanRecord(
    input.session,
    input.command.shotPlanId
  );
  if (source.type !== 'shot-list') {
    throw new ProjectDataError('CORE_SHOT_PLAN_TYPE_INVALID', 'Copy applies to Shot List plans. Create a new Previs plan and adapt its source when needed.');
  }
  requireScene(input.session, source.sceneId);
  const sourceShots = listShotRecords(input.session, source.id);
  const ids = createUniqueIdAllocator(
    input.idGenerator ?? createRandomIdGenerator()
  );
  const shotPlanId = ids('shot_plan');
  const writeSet = createProjectAssetFileWriteSet({
    files: input.files,
  });
  try {
    input.session.db.transaction((tx) => {
      const session = { ...input.session, db: tx };
      const number = allocateShotPlanNumber(session, source.sceneId);
      insertShotPlanRecord(session, {
        id: shotPlanId,
        type: source.type,
        sceneId: source.sceneId,
        number,
        title: source.title,
        coverage: parseStoredShotPlanCoverage(source.coverage, source.id),
        now: input.now,
      });
      const copiedShots = sourceShots.map((shot) => ({
        sourceShotId: shot.id,
        id: ids('shot'),
        title: shot.title,
        description: shot.description,
        brief: parseStoredShotBrief(shot.brief, shot.id),
      }));
      const numbers = reserveInitialShotNumbers({
        session,
        shotPlanId,
        shots: copiedShots,
        now: input.now,
      });
      insertShotRecords(session, {
        shotPlanId,
        shots: copiedShots.map((shot, index) => ({
          ...shot,
          number: numbers[index]!,
        })),
        now: input.now,
      });
      for (const copiedShot of copiedShots) {
        copySelectedShotImage({
          session,
          files: input.files,
          writeSet,
          sourceShotId: copiedShot.sourceShotId,
          destinationShotId: copiedShot.id,
          destinationShotPlanId: shotPlanId,
          ids,
          now: input.now,
        });
      }
    });
    commitProjectAssetFileWriteSet(writeSet);
  } catch (error) {
    rollbackProjectAssetFileWriteSet(writeSet);
    throw error;
  }
  return shotPlanId;
}
