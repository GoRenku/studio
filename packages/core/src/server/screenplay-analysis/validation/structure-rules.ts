import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import {
  analysisIssue,
  duplicateIssues,
  exactOrderIssues,
  sceneIdIssues,
  unknownSceneIssue,
  type ScreenplayAnalysisRuleContext,
} from './rule-context.js';

const ACT_ROLES = ['actOne', 'actTwo', 'actThree'] as const;
const BEAT_ROLES = ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution'] as const;

/** Act segments: three, in role order, covering every Scene once, matching source Acts when there are any. */
export function actSegmentIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { analysis, filePath } = context;
  const issues = analysis.actSegments.flatMap((segment, index) => {
    const path = ['actSegments', String(index)];
    const expectedSourceScenes = context.expectedActSceneIds?.[index];
    return [
      ...(segment.role === ACT_ROLES[index] ? [] : [analysisIssue(`Act segment ${index + 1} must use role ${ACT_ROLES[index]}.`, [...path, 'role'], filePath)]),
      ...sceneIdIssues(segment.sceneIds, context, [...path, 'sceneIds']),
      ...(expectedSourceScenes && JSON.stringify(segment.sceneIds) !== JSON.stringify(expectedSourceScenes)
        ? [analysisIssue(
          `Act segment ${index + 1} must reflect the current source Act Scene membership. Put boundary criticism in suggestions without creating alternate Act boundaries.`,
          [...path, 'sceneIds'],
          filePath,
        )]
        : []),
    ];
  });
  return [
    ...issues,
    ...exactOrderIssues(analysis.actSegments.flatMap((segment) => segment.sceneIds), context.orderedSceneIds, ['actSegments'], 'Act segments', filePath),
  ];
}

/** Key beats: every role exactly once, each on a current Scene when it names one. */
export function keyBeatIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { analysis, filePath } = context;
  return [
    ...duplicateIssues(analysis.keyBeats.map((beat) => beat.key), ['keyBeats'], 'key beat', filePath),
    ...BEAT_ROLES.filter((role) => !analysis.keyBeats.some((beat) => beat.key === role))
      .map((role) => analysisIssue(`Key beat is required: ${role}.`, ['keyBeats'], filePath)),
    ...analysis.keyBeats.flatMap((beat, index) => beat.sceneId && !context.sceneIds.has(beat.sceneId)
      ? [unknownSceneIssue(['keyBeats', String(index), 'sceneId'], filePath)]
      : []),
  ];
}

/** Scene analyses and optional Scene groups follow the current Scenes exactly, in order. */
export function sceneCoverageIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { analysis, filePath } = context;
  const groups = analysis.sceneGroups;
  return [
    ...exactOrderIssues(analysis.sceneAnalyses.map((entry) => entry.sceneId), context.orderedSceneIds, ['sceneAnalyses'], 'Scene analyses', filePath),
    ...(groups
      ? [
        ...groups.flatMap((group, index) => sceneIdIssues(group.sceneIds, context, ['sceneGroups', String(index), 'sceneIds'])),
        ...exactOrderIssues(groups.flatMap((group) => group.sceneIds), context.orderedSceneIds, ['sceneGroups'], 'Scene groups', filePath),
      ]
      : []),
  ];
}
