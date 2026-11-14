import type { ErrorObject } from 'ajv/dist/2020.js';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import {
  castStandInValidator,
  locationSetLayoutValidator,
  propStandInValidator,
  shotPlanStagingValidator,
} from '#json-validators/staging-json.js';
import { ProjectDataError } from '../project-data-error.js';

/** The staging documents Core stores as JSON, keyed by the validator of the schema that defines them. */
const STAGING_JSON_VALIDATORS = {
  staging: shotPlanStagingValidator,
  setLayout: locationSetLayoutValidator,
  castStandIn: castStandInValidator,
  propStandIn: propStandInValidator,
} as const;

export type StagingJsonKind = keyof typeof STAGING_JSON_VALIDATORS;

export interface StagingJsonIssueContext {
  code: string;
  suggestion: string;
  basePath?: string[];
  filePath?: string;
}

/** Returns every structural issue of `value` against the schema of `kind`. */
export function stagingJsonShapeIssues(kind: StagingJsonKind, value: unknown, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const validator = STAGING_JSON_VALIDATORS[kind];
  if (validator(value)) {
    return [];
  }
  const seen = new Set<string>();
  return (validator.errors ?? []).map((error) => mapAjvError(error, context)).filter((issue) => {
    const key = `${issue.location.path.join('.')}|${issue.message}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/** Parses JSON text that must hold an object; reports a structured issue otherwise. */
export function parseStagingJsonText(text: string, context: StagingJsonIssueContext): unknown {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid(context, [stagingJsonIssue('Input must be valid JSON.', [], context)]);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid(context, [stagingJsonIssue('Input must be a JSON object.', [], context)]);
  }
  return value;
}

export function stagingJsonIssue(message: string, path: string[], context: StagingJsonIssueContext, code = context.code): DiagnosticIssue {
  return createDiagnosticError(
    code,
    message,
    { path: [...(context.basePath ?? []), ...path], ...(context.filePath ? { filePath: context.filePath } : {}) },
    context.suggestion
  );
}

export function invalid(context: StagingJsonIssueContext, issues: DiagnosticIssue[], message = 'The document failed validation.'): ProjectDataError {
  return new ProjectDataError(context.code, message, { issues, suggestion: context.suggestion });
}

function mapAjvError(error: ErrorObject, context: StagingJsonIssueContext): DiagnosticIssue {
  const path = error.instancePath.split('/').slice(1);
  if (error.keyword === 'required') {
    path.push(String(error.params.missingProperty));
  }
  if (error.keyword === 'additionalProperties') {
    path.push(String(error.params.additionalProperty));
  }
  const where = [...(context.basePath ?? []), ...path].join('.') || '<root>';
  return stagingJsonIssue(`Invalid value at ${where}: ${error.message ?? error.keyword}.`, path, context);
}
