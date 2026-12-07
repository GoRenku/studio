import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { AudienceQuestion } from '../../../client/screenplay-analysis/index.js';
import {
  analysisIssue,
  duplicateIssues,
  unknownSceneIssue,
  type ScreenplayAnalysisRuleContext,
} from './rule-context.js';

/** Audience questions: unique keys, at least one main question, and current Scenes in raise-then-answer order. */
export function audienceQuestionIssues(context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { analysis, filePath } = context;
  const questions = analysis.audienceQuestions;
  return [
    ...duplicateIssues(questions.map((question) => question.key), ['audienceQuestions'], 'audience question key', filePath),
    ...(questions.some((question) => question.isMain)
      ? []
      : [analysisIssue('At least one audience question must be a main question.', ['audienceQuestions'], filePath)]),
    ...questions.flatMap((question, index) => questionIssues(question, ['audienceQuestions', String(index)], context)),
  ];
}

function questionIssues(question: AudienceQuestion, path: string[], context: ScreenplayAnalysisRuleContext): DiagnosticIssue[] {
  const { filePath } = context;
  const raisedAt = context.orderedSceneIds.indexOf(question.raisedInSceneId);
  const answeredAt = question.answeredInSceneId === undefined ? null : context.orderedSceneIds.indexOf(question.answeredInSceneId);
  return [
    ...(raisedAt < 0 ? [unknownSceneIssue([...path, 'raisedInSceneId'], filePath)] : []),
    ...(answeredAt !== null && answeredAt < 0 ? [unknownSceneIssue([...path, 'answeredInSceneId'], filePath)] : []),
    ...(answeredAt !== null && answeredAt >= 0 && raisedAt >= 0 && answeredAt < raisedAt
      ? [analysisIssue('An audience question cannot be answered before the Scene that raises it.', [...path, 'answeredInSceneId'], filePath)]
      : []),
    ...((question.answeredInSceneId === undefined) === (question.answer === undefined)
      ? []
      : [analysisIssue('An audience question has an answer exactly when it names the Scene that answers it.', [...path, 'answer'], filePath)]),
  ];
}
