import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ScreenplayAnalysisCritique } from '../../../client/screenplay-analysis/index.js';
import { unknownSceneIssue, type ScreenplayAnalysisRuleContext } from './rule-context.js';

/** Critique evidence and suggested-Scene anchors name current Scenes. */
export function sceneReferenceIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { analysis, filePath } = context;
  const critiques: Array<{ path: string[]; critique: ScreenplayAnalysisCritique }> = [
    ...analysis.actSegments.map((part, index) => ({ path: ['actSegments', String(index)], critique: part.critique })),
    ...analysis.keyBeats.map((part, index) => ({ path: ['keyBeats', String(index)], critique: part.critique })),
    ...(analysis.sceneGroups ?? []).map((part, index) => ({ path: ['sceneGroups', String(index)], critique: part.critique })),
    ...analysis.sceneAnalyses.map((part, index) => ({ path: ['sceneAnalyses', String(index)], critique: part.critique })),
  ];
  return [
    ...critiques.flatMap(({ path, critique }) => critique.evidence.flatMap((evidence, index) => evidence.sceneId && !context.sceneIds.has(evidence.sceneId)
      ? [unknownSceneIssue([...path, 'critique', 'evidence', String(index), 'sceneId'], filePath)]
      : [])),
    ...analysis.suggestedScenes.flatMap((suggestion, index) => {
      const anchor = 'beforeSceneId' in suggestion.placement ? suggestion.placement.beforeSceneId : suggestion.placement.afterSceneId;
      return anchor && context.sceneIds.has(anchor) ? [] : [unknownSceneIssue(['suggestedScenes', String(index), 'placement'], filePath)];
    }),
  ];
}
