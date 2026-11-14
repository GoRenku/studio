import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import {
  castingRoundCreateDocumentValidator,
  castingSettingsValidator,
  castLooksPlanDocumentValidator,
  castWardrobePlanDocumentValidator,
} from '#json-validators/casting-documents.js';
import type {
  CastingRoundCreateDocument,
  CastingSettings,
  CastLooksPlanDocument,
  CastWardrobePlanDocument,
} from '../../client/casting/model.js';
import { throwCastingIssues } from './diagnostics.js';

/** Parses a casting JSON file; the shape is checked by the matching assert. */
export function parseCastingJson(input: { contents: string; filePath?: string }): unknown {
  try {
    return JSON.parse(input.contents);
  } catch {
    return throwCastingIssues([shapeIssue('Input must be a valid JSON object.', [], input.filePath)]);
  }
}

export function assertCastLooksPlanShape(value: unknown, filePath?: string): asserts value is CastLooksPlanDocument {
  assertShape(castLooksPlanDocumentValidator, value, filePath);
}

export function assertCastWardrobePlanShape(value: unknown, filePath?: string): asserts value is CastWardrobePlanDocument {
  assertShape(castWardrobePlanDocumentValidator, value, filePath);
}

export function assertCastingRoundCreateShape(value: unknown, filePath?: string): asserts value is CastingRoundCreateDocument {
  assertShape(castingRoundCreateDocumentValidator, value, filePath);
}

export function assertCastingSettingsShape(value: unknown, filePath?: string): asserts value is CastingSettings {
  assertShape(castingSettingsValidator, value, filePath);
}

function assertShape(validate: ValidateFunction, value: unknown, filePath?: string): void {
  if (!validate(value)) {
    throwCastingIssues((validate.errors ?? []).map((error) => ajvIssue(error, filePath)));
  }
}

function ajvIssue(error: ErrorObject, filePath?: string): DiagnosticIssue {
  const path = error.instancePath.split('/').filter(Boolean).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  const field = error.keyword === 'required' ? [...path, String(error.params.missingProperty)] : path;
  const message = error.keyword === 'additionalProperties'
    ? `Unknown field: ${String(error.params.additionalProperty)}.`
    : `${field.join('.') || 'document'} ${error.message ?? 'is invalid'}.`;
  return shapeIssue(message, field, filePath);
}

function shapeIssue(message: string, path: string[], filePath?: string): DiagnosticIssue {
  return createDiagnosticError('CASTING_DOCUMENT_INVALID', message, { path, ...(filePath ? { filePath } : {}) });
}
