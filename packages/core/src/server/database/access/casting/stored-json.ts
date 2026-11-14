import type { ValidateFunction } from 'ajv/dist/2020.js';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import {
  storedCastingEstimatedCostValidator,
  storedCastingIdListValidator,
  storedCastingRoutesValidator,
  storedCastingTextListValidator,
} from '#json-validators/stored-casting-json.js';
import type { CastingEstimatedCost, CastingRoute } from '../../../../client/casting/model.js';
import { ProjectDataError } from '../../../project-data-error.js';

/** Parses a stored casting JSON column against its schema; invalid storage fails fast. */
function parseStored<T>(validate: ValidateFunction, value: string, location: string[]): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw storedInvalid(location);
  }
  if (!validate(parsed)) {
    throw storedInvalid(location);
  }
  return parsed as T;
}

export function parseStoredCastingRoutes(value: string, location: string[]): CastingRoute[] {
  return parseStored(storedCastingRoutesValidator, value, location);
}

export function parseStoredCastingEstimatedCost(value: string | null, location: string[]): CastingEstimatedCost | null {
  return value === null ? null : parseStored(storedCastingEstimatedCostValidator, value, location);
}

export function parseStoredCastingIdList(value: string, location: string[]): string[] {
  return parseStored(storedCastingIdListValidator, value, location);
}

export function parseStoredCastingTextList(value: string, location: string[]): string[] {
  return parseStored(storedCastingTextListValidator, value, location);
}

function storedInvalid(location: string[]): ProjectDataError {
  return new ProjectDataError('CASTING_STORED_INVALID', `Stored casting data is invalid: ${location.join('.')}.`, {
    issues: [createDiagnosticError('CASTING_STORED_INVALID', 'Stored casting JSON does not match its schema.', { path: location })],
    suggestion: 'Rewrite the Looks, wardrobe plan or casting round with the renku cast commands.',
  });
}
