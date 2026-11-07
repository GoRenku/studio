import Ajv2020, { type ErrorObject } from 'ajv/dist/2020.js';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { locationSetLayoutSchema } from '../../client/location-set-layouts/set-layout-json-schema.js';
import { shotPlanStagingSchema } from '../../client/shot-plan-staging/staging-json-schema.js';
import { castStandInSchema, propStandInSchema } from '../../client/stand-ins/stand-in-json-schemas.js';
import { ProjectDataError } from '../project-data-error.js';

/** The staging documents Core stores as JSON, keyed by the schema that defines them. */
const STAGING_JSON_SCHEMAS = {
  staging: shotPlanStagingSchema,
  setLayout: locationSetLayoutSchema,
  castStandIn: castStandInSchema,
  propStandIn: propStandInSchema,
} as const;

export type StagingJsonKind = keyof typeof STAGING_JSON_SCHEMAS;

export interface StagingJsonIssueContext {
  code: string;
  suggestion: string;
  basePath?: string[];
  filePath?: string;
}

let cachedAjv: Ajv2020 | undefined;

function getAjv(): Ajv2020 {
  if (cachedAjv) {
    return cachedAjv;
  }
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    strictRequired: false,
    removeAdditional: false,
    useDefaults: false,
    coerceTypes: false,
  });
  for (const schema of Object.values(STAGING_JSON_SCHEMAS)) {
    ajv.addSchema(schema);
  }
  cachedAjv = ajv;
  return ajv;
}

/** Returns every structural issue of `value` against the schema of `kind`. */
export function stagingJsonShapeIssues(kind: StagingJsonKind, value: unknown, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const validator = getAjv().getSchema(STAGING_JSON_SCHEMAS[kind].$id);
  if (!validator) {
    throw new ProjectDataError(context.code, `The ${kind} schema is unavailable.`);
  }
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
