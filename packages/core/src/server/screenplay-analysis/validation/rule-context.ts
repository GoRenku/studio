import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ScreenplayAnalysis } from '../../../client/screenplay-analysis/index.js';

export const SCREENPLAY_ANALYSIS_ISSUE_CODE = 'PROJECT_DATA330';

/** What every semantic rule reads: the analysis and the current Project it must match. */
export interface ScreenplayAnalysisRuleContext {
  analysis: ScreenplayAnalysis;
  orderedSceneIds: string[];
  sceneIds: ReadonlySet<string>;
  castMemberIds: ReadonlySet<string>;
  expectedActSceneIds?: string[][];
  filePath?: string;
}

export type ScreenplayAnalysisRule = (context: ScreenplayAnalysisRuleContext) => DiagnosticIssue[];

export function analysisIssue(message: string, path: string[], filePath?: string): DiagnosticIssue {
  return createDiagnosticError(
    SCREENPLAY_ANALYSIS_ISSUE_CODE,
    message,
    { path, ...(filePath ? { filePath } : {}) },
    'Use the current Screenplay Analysis contract and current Scene IDs.',
  );
}

export function unknownSceneIssue(path: string[], filePath?: string): DiagnosticIssue {
  return analysisIssue('Screenplay Analysis references an unknown Scene.', path, filePath);
}

export function duplicateIssues(values: string[], path: string[], label: string, filePath?: string): DiagnosticIssue[] {
  const seen = new Set<string>();
  return values.flatMap((value, index) => {
    const duplicate = seen.has(value);
    seen.add(value);
    return duplicate ? [analysisIssue(`Duplicate ${label}: ${value}.`, [...path, String(index)], filePath)] : [];
  });
}

export function exactOrderIssues(actual: string[], expected: string[], path: string[], label: string, filePath?: string): DiagnosticIssue[] {
  return JSON.stringify(actual) === JSON.stringify(expected)
    ? []
    : [analysisIssue(`${label} must partition every current Scene exactly once in canonical order.`, path, filePath)];
}

export function sceneIdIssues(values: string[], context: ScreenplayAnalysisRuleContext, path: string[]): DiagnosticIssue[] {
  return [
    ...duplicateIssues(values, path, 'Scene id', context.filePath),
    ...values.flatMap((value, index) => context.sceneIds.has(value) ? [] : [unknownSceneIssue([...path, String(index)], context.filePath)]),
  ];
}
