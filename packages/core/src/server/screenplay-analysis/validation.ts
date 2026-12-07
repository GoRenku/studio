import type { ErrorObject } from 'ajv/dist/2020.js';
import {
  buildDiagnosticResult,
  throwIfDiagnosticResultInvalid,
  type DiagnosticIssue,
  type DiagnosticResult,
} from '@gorenku/studio-diagnostics';
import { screenplayAnalysisValidator } from '#json-validators/screenplay-analysis.js';
import type { ScreenplayAnalysis } from '../../client/screenplay-analysis/index.js';
import type { Screenplay } from '../../client/screenplay/index.js';
import {
  SCREENPLAY_ANALYSIS_ISSUE_CODE as CODE,
  analysisIssue as issue,
  type ScreenplayAnalysisRule,
} from './validation/rule-context.js';
import { actSegmentIssues, keyBeatIssues, sceneCoverageIssues } from './validation/structure-rules.js';
import { storyLineIssues } from './validation/story-line-rules.js';
import { audienceQuestionIssues } from './validation/audience-question-rules.js';
import { sceneReferenceIssues } from './validation/reference-rules.js';

/** The current Project an analysis must match. */
export interface ScreenplayAnalysisTarget {
  analysis: ScreenplayAnalysis;
  screenplay: Screenplay;
  castMemberIds: ReadonlySet<string>;
  filePath?: string;
  expectedActSceneIds?: string[][];
}

const SEMANTIC_RULES: readonly ScreenplayAnalysisRule[] = [
  storyLineIssues,
  actSegmentIssues,
  keyBeatIssues,
  sceneCoverageIssues,
  audienceQuestionIssues,
  sceneReferenceIssues,
];

export function parseScreenplayAnalysis(input: { contents: string; filePath?: string }): ScreenplayAnalysis {
  let value: unknown;
  try {
    value = JSON.parse(input.contents);
  } catch {
    invalid([issue('Input must be a valid JSON object.', [], input.filePath)]);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    invalid([issue('Input must be a valid JSON object.', [], input.filePath)]);
  }
  return value as ScreenplayAnalysis;
}

export function validateScreenplayAnalysis(input: ScreenplayAnalysisTarget): DiagnosticResult {
  const shapeIssues = validateShape(input.analysis, input.filePath);
  return buildDiagnosticResult(shapeIssues.length > 0 ? shapeIssues : validateSemantics(input));
}

export function assertScreenplayAnalysis(input: ScreenplayAnalysisTarget): DiagnosticIssue[] {
  const result = validateScreenplayAnalysis(input);
  throwIfDiagnosticResultInvalid(result, {
    code: CODE,
    message: 'Screenplay Analysis JSON failed validation.',
    suggestion: 'Fix the reported Screenplay Analysis issues and run the command again.',
  });
  return result.warnings;
}

export function parseStoredScreenplayAnalysis(input: {
  value: string;
  path?: string[];
}): ScreenplayAnalysis {
  let analysis: ScreenplayAnalysis;
  try {
    analysis = JSON.parse(input.value) as ScreenplayAnalysis;
  } catch {
    invalid([issue('Stored Screenplay Analysis must be valid JSON.', input.path ?? ['screenplayAnalysis', 'document'])]);
  }
  const result = buildDiagnosticResult(validateShape(analysis));
  throwIfDiagnosticResultInvalid(result, {
    code: CODE,
    message: 'Stored Screenplay Analysis JSON failed validation.',
    suggestion: 'Repair the stored Screenplay Analysis JSON.',
  });
  return analysis;
}

export function serializeScreenplayAnalysis(input: ScreenplayAnalysisTarget): string {
  assertScreenplayAnalysis(input);
  return JSON.stringify(input.analysis);
}

function validateShape(value: unknown, filePath?: string): DiagnosticIssue[] {
  return screenplayAnalysisValidator(value) ? [] : mapAjvErrors(screenplayAnalysisValidator.errors ?? [], filePath);
}

function validateSemantics(input: ScreenplayAnalysisTarget): DiagnosticIssue[] {
  const orderedSceneIds = input.screenplay.scenes.map((scene) => scene.id);
  const context = {
    analysis: input.analysis,
    orderedSceneIds,
    sceneIds: new Set(orderedSceneIds),
    castMemberIds: input.castMemberIds,
    ...(input.expectedActSceneIds ? { expectedActSceneIds: input.expectedActSceneIds } : {}),
    ...(input.filePath ? { filePath: input.filePath } : {}),
  };
  return SEMANTIC_RULES.flatMap((rule) => rule(context));
}

function mapAjvErrors(errors: ErrorObject[], filePath?: string): DiagnosticIssue[] {
  return errors.map((error) => {
    const path = error.instancePath.split('/').slice(1).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
    if (error.keyword === 'required') {
      path.push(String(error.params.missingProperty));
    }
    if (error.keyword === 'additionalProperties') {
      path.push(String(error.params.additionalProperty));
    }
    return issue(`Invalid Screenplay Analysis value at ${path.join('.') || '<root>'}.`, path, filePath);
  });
}

function invalid(issues: DiagnosticIssue[]): never {
  throwIfDiagnosticResultInvalid(buildDiagnosticResult(issues), {
    code: CODE,
    message: 'Screenplay Analysis JSON failed validation.',
    suggestion: 'Provide a valid Screenplay Analysis JSON object.',
  });
  throw new Error('unreachable');
}
