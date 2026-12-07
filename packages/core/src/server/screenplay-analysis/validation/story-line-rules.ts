import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { analysisIssue, type ScreenplayAnalysisRuleContext } from './rule-context.js';

/** The story line belongs to a current Cast Member. */
export function storyLineIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { castMemberId } = context.analysis.storyLine;
  return context.castMemberIds.has(castMemberId)
    ? []
    : [analysisIssue('The story line must belong to a current Cast Member.', ['storyLine', 'castMemberId'], context.filePath)];
}
