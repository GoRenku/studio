import type { ErrorObject } from 'ajv/dist/2020.js';
import {
  fdxUpdateReviewValidator,
  importFdxScreenplayReportValidator,
} from '#json-validators/screenplay-fdx.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { ImportFdxScreenplayReport } from './contracts.js';

export function assertValidFdxImportReport(
  value: unknown,
): asserts value is ImportFdxScreenplayReport {
  if (!importFdxScreenplayReportValidator(value)) {
    throw new ProjectDataError(
      'SCREENPLAY_FDX_IMPORT_INVALID',
      `FDX import report failed validation: ${errorsText(importFdxScreenplayReportValidator.errors)}.`,
    );
  }
}

export function assertValidFdxUpdateReview(value: unknown): void {
  if (!fdxUpdateReviewValidator(value)) {
    throw new ProjectDataError('SCREENPLAY_FDX_IMPORT_INVALID',
      `FDX update review failed validation: ${errorsText(fdxUpdateReviewValidator.errors)}.`);
  }
}

/** Formats validation errors the way Ajv's `errorsText` does with its default options. */
function errorsText(errors: ErrorObject[] | null | undefined): string {
  if (!errors || errors.length === 0) {
    return 'No errors';
  }
  return errors.map((error) => `data${error.instancePath} ${error.message}`).join(', ');
}
