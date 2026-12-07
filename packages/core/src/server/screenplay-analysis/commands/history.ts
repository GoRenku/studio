import type {
  ScreenplayAnalysisListReport,
  ScreenplayAnalysisReadReport,
  ScreenplayAnalysisValidationReport,
  ScreenplayAnalysisWriteReport,
} from '../../../client/screenplay-analysis/index.js';
import { withProject } from '../../project-operation.js';
import { createRandomIdGenerator, createUniqueIdAllocator } from '../../entity-ids.js';
import { ProjectDataError } from '../../project-data-error.js';
import type {
  ReadScreenplayAnalysisInput,
  ScreenplayAnalysisProjectInput,
  SetActiveScreenplayAnalysisInput,
  ValidateScreenplayAnalysisInput,
  WriteScreenplayAnalysisInput,
} from '../../project-data-service-contracts.js';
import { readCanonicalScreenplay } from '../../screenplay/projections/screenplay.js';
import { selectScenesInProductionNumberRange } from '../../screenplay/scene-selection.js';
import {
  listScreenplayAnalysisRecords,
  readActiveScreenplayAnalysisId,
  readActiveScreenplayAnalysisRecord,
  readStoredScreenplayAnalysis,
  requireScreenplayAnalysisRecord,
  setActiveScreenplayAnalysisRecord,
  toScreenplayAnalysisSummary,
  writeScreenplayAnalysisRecord,
} from '../persistence.js';
import { analysisResourceKeys } from '../story-arc-resource.js';
import { assertScreenplayAnalysis, type ScreenplayAnalysisTarget } from '../validation.js';
import { listCastMemberRecords } from '../../database/access/cast-members.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import { SCREENPLAY_ANALYSIS_NEEDS_REFRESH_HELP, screenplayAnalysisFreshness } from '../freshness.js';
import { requireSupportedScreenplayAnalysis } from '../eligibility.js';
import { limitScreenplayAnalysisToScenes } from '../scene-range.js';

export async function listScreenplayAnalyses(
  input: ScreenplayAnalysisProjectInput = {},
): Promise<ScreenplayAnalysisListReport> {
  return withProject(input, ({ project, session }) => {
    return {
      valid: true,
      warnings: [],
      project,
      resourceKeys: analysisResourceKeys(),
      analyses: listScreenplayAnalysisRecords({ session }),
      activeAnalysisId: readActiveScreenplayAnalysisId(session),
    };
  });
}

export async function readScreenplayAnalysis(
  input: ReadScreenplayAnalysisInput,
): Promise<ScreenplayAnalysisReadReport> {
  return withProject(input, ({ project, session }) => {
    const activeAnalysisId = readActiveScreenplayAnalysisId(session);
    const sceneIds = input.scenes === undefined
      ? null
      : new Set(selectScenesInProductionNumberRange(readCanonicalScreenplay(session), input.scenes).map((scene) => scene.id));
    const row = input.active
      ? readActiveScreenplayAnalysisRecord(session)
      : requireScreenplayAnalysisRecord(session, requiredAnalysisId(input.analysisId));
    if (!row) {
      return {
        valid: true,
        warnings: [],
        project,
        resourceKeys: analysisResourceKeys(),
        analysis: null,
        summary: null,
        activeAnalysisId,
        freshness: 'current',
        needsRefresh: false,
        freshnessHelp: null,
      };
    }
    const freshness = screenplayAnalysisFreshness(session, row);
    const analysis = readStoredScreenplayAnalysis({ row });
    return {
      valid: true,
      warnings: [],
      project,
      resourceKeys: analysisResourceKeys(row.id),
      analysis: sceneIds ? limitScreenplayAnalysisToScenes(analysis, sceneIds) : analysis,
      summary: toScreenplayAnalysisSummary({ session, row, activeAnalysisId }),
      activeAnalysisId,
      freshness,
      needsRefresh: freshness === 'needsRefresh',
      freshnessHelp: freshness === 'needsRefresh' ? SCREENPLAY_ANALYSIS_NEEDS_REFRESH_HELP : null,
    };
  });
}

export async function validateScreenplayAnalysis(
  input: ValidateScreenplayAnalysisInput,
): Promise<ScreenplayAnalysisValidationReport> {
  return withProject(input, ({ project, session }) => {
    const warnings = assertScreenplayAnalysis(analysisTarget(session, input));
    return {
      valid: true,
      warnings,
      project,
      resourceKeys: analysisResourceKeys(),
    };
  });
}

export async function writeScreenplayAnalysis(
  input: WriteScreenplayAnalysisInput,
): Promise<ScreenplayAnalysisWriteReport> {
  return withProject(input, ({ project, session }) => {
    const target = analysisTarget(session, input);
    const warnings = assertScreenplayAnalysis(target);
    const analysisId = createUniqueIdAllocator(input.idGenerator ?? createRandomIdGenerator())('screenplay_analysis');
    const now = new Date().toISOString();
    session.db.transaction((tx) => {
      const txSession = { ...session, db: tx };
      writeScreenplayAnalysisRecord({ session: txSession, id: analysisId, target, now });
      setActiveScreenplayAnalysisRecord(txSession, { analysisId, now });
    });
    const row = requireScreenplayAnalysisRecord(session, analysisId);
    return {
      valid: true,
      warnings,
      project,
      resourceKeys: analysisResourceKeys(analysisId),
      analysis: toScreenplayAnalysisSummary({ session, row, activeAnalysisId: analysisId }),
      activeAnalysisId: analysisId,
      changes: [
        { type: 'screenplayAnalysis.created', analysisId },
        { type: 'screenplayAnalysis.activeSet', analysisId },
      ],
    };
  });
}

export async function setActiveScreenplayAnalysis(
  input: SetActiveScreenplayAnalysisInput,
): Promise<ScreenplayAnalysisWriteReport> {
  return withProject(input, ({ project, session }) => {
    const now = new Date().toISOString();
    setActiveScreenplayAnalysisRecord(session, { analysisId: input.analysisId, now });
    const row = requireScreenplayAnalysisRecord(session, input.analysisId);
    return {
      valid: true,
      warnings: [],
      project,
      resourceKeys: analysisResourceKeys(input.analysisId),
      analysis: toScreenplayAnalysisSummary({ session, row, activeAnalysisId: input.analysisId }),
      activeAnalysisId: input.analysisId,
      changes: [{ type: 'screenplayAnalysis.activeSet', analysisId: input.analysisId }],
    };
  });
}

function requiredAnalysisId(value: string | undefined): string {
  if (value?.trim()) {
    return value.trim();
  }
  throw new ProjectDataError('PROJECT_DATA262', 'Screenplay Analysis id is required.', {
    suggestion: 'Use --analysis <analysis-id> or --active.',
  });
}

/** The analysis with the current Screenplay, Cast and source Acts it must match. */
function analysisTarget(
  session: DatabaseSession,
  input: Pick<ValidateScreenplayAnalysisInput, 'analysis' | 'filePath'>,
): ScreenplayAnalysisTarget {
  const screenplay = readCanonicalScreenplay(session);
  const method = requireSupportedScreenplayAnalysis(screenplay);
  return {
    analysis: input.analysis,
    screenplay,
    castMemberIds: new Set(listCastMemberRecords(session).map((castMember) => castMember.id)),
    ...(input.filePath ? { filePath: input.filePath } : {}),
    ...(method.sourceActMode === 'sourceThreeAct'
      ? { expectedActSceneIds: method.sourceActs.map((act) => act.sceneIds) }
      : {}),
  };
}
