import {
  createDiagnosticWarning,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';
import { eq } from 'drizzle-orm';
import { readLatestPrevisRender } from '../shot-plan-previs/projection.js';
import type {
  ShotPlan,
  ShotPlanListReport,
  ShotPlanReport,
} from '../../client/shot-plans.js';
import { assetFileSelectionTargetKey } from '../asset-files/selection-targets.js';
import { listAssetFilesInSession } from '../asset-files/projection.js';
import { readSelectedAssetFileRecord } from '../database/access/selected-asset-files.js';
import { readProjectRecord } from '../database/access/project.js';
import {
  listSceneShotPlanRecords,
  requireShotPlanRecord,
  type ShotPlanRecord,
} from '../database/access/shot-plans/plan-records.js';
import { listShotRecords } from '../database/access/shot-plans/shot-records.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import { scenes } from '../schema/index.js';
import { studioSceneShotPlansResourceKey } from '../studio-coordination/resource-keys.js';
import { shotPlanHasStaging } from '../shot-plan-staging/plan-rules.js';
import { resolveShotPlanBeatContext } from './beat-context.js';
import {
  parseStoredShotBrief,
  parseStoredShotPlanCoverage,
} from './validation.js';

export function projectShotPlanReport(input: {
  session: DatabaseSession;
  projectFolder: string;
  shotPlanId: string;
}): ShotPlanReport {
  const record = requireShotPlanRecord(input.session, input.shotPlanId);
  const projection = projectShotPlan(input.session, record);
  const beatContext = resolveShotPlanBeatContext({
    session: input.session,
    sceneId: record.sceneId,
    coverage: projection.shotPlan.coverage,
  });
  return {
    valid: true,
    project: projectReport(input),
    shotPlan: projection.shotPlan,
    coveredBeats: beatContext.coveredBeats,
    warnings: [
      ...projection.warnings,
      ...beatContext.warnings,
      ...sceneWarnings(input.session, record.sceneId),
    ],
    resourceKeys: [studioSceneShotPlansResourceKey(record.sceneId)],
  };
}

export function projectSceneShotPlanListReport(input: {
  session: DatabaseSession;
  projectFolder: string;
  sceneId: string;
}): ShotPlanListReport {
  const projected = listSceneShotPlanRecords(input.session, input.sceneId).map(
    (record) => {
      const projection = projectShotPlan(input.session, record);
      const beatContext = resolveShotPlanBeatContext({
        session: input.session,
        sceneId: record.sceneId,
        coverage: projection.shotPlan.coverage,
      });
      return { ...projection, beatContext };
    }
  );
  return {
    valid: true,
    project: projectReport(input),
    shotPlans: projected.map((item) => ({
      shotPlan: item.shotPlan,
      previsRender: item.shotPlan.type === 'previs' ? readLatestPrevisRender(input.session, item.shotPlan.id) : null,
      hasStaging: item.shotPlan.type === 'previs' && shotPlanHasStaging(input.session, item.shotPlan.id),
      coveredBeats: item.beatContext.coveredBeats,
    })),
    warnings: [
      ...projected.flatMap((item) => item.warnings),
      ...projected.flatMap((item) => item.beatContext.warnings),
      ...sceneWarnings(input.session, input.sceneId),
    ],
    resourceKeys: [studioSceneShotPlansResourceKey(input.sceneId)],
  };
}

function projectShotPlan(
  session: DatabaseSession,
  record: ShotPlanRecord
): { shotPlan: ShotPlan; warnings: DiagnosticIssue[] } {
  const coverage = parseStoredShotPlanCoverage(record.coverage, record.id);
  return {
    shotPlan: {
      id: record.id,
      type: record.type,
      number: record.number,
      sceneId: record.sceneId,
      title: record.title,
      coverage,
      shots: listShotRecords(session, record.id).map((shot) => ({
        ...projectShotImages(session, shot.id),
        id: shot.id,
        number: shot.number,
        position: shot.position,
        title: shot.title,
        description: shot.description,
        brief: parseStoredShotBrief(shot.brief, shot.id),
      })),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    warnings: [],
  };
}

function projectShotImages(
  session: DatabaseSession,
  shotId: string
): Pick<import('../../client/shot-plans.js').Shot, 'images' | 'selectedImageId'> {
  const owner = { kind: 'shot' as const, id: shotId };
  return {
    images: listAssetFilesInSession(session, {
      owner,
      type: 'shot_image',
    }),
    selectedImageId:
      readSelectedAssetFileRecord(
        session,
        assetFileSelectionTargetKey(owner)
      )?.assetFileId ?? null,
  };
}

function projectReport(input: {
  session: DatabaseSession;
  projectFolder: string;
}): ShotPlanReport['project'] {
  const project = readProjectRecord(input.session);
  if (!project) {
    throw new ProjectDataError(
      'PROJECT_DATA021',
      `Project database has no project row: ${input.session.databasePath}.`
    );
  }
  return {
    projectName: project.projectName,
    id: project.id,
    projectFolder: input.projectFolder,
  };
}

function sceneWarnings(
  session: DatabaseSession,
  sceneId: string
): DiagnosticIssue[] {
  const scene = session.db
    .select({ id: scenes.id })
    .from(scenes)
    .where(eq(scenes.id, sceneId))
    .get();
  return scene
    ? []
    : [
        createDiagnosticWarning(
          'CORE_SHOT_PLAN_SCENE_MISSING',
          `Shot Plan Scene is unavailable: ${sceneId}.`,
          { path: ['shotPlan', 'sceneId'] }
        ),
      ];
}
