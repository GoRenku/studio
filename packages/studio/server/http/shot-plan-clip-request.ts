import {
  createDiagnosticError,
  createStructuredError,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';
import {
  assertHttpRequestFields,
  readHttpRequestRecord,
} from './request-validation.js';

const CONTEXT = 'clip create request';

/**
 * Reads the optional clip create body. An empty body makes a clip from the
 * revision's cut; Core checks that a named coverage video belongs to it.
 */
export function readShotPlanClipCreateRequest(body: string): { coverageVideoId: string | null } {
  if (body.trim() === '') {
    return { coverageVideoId: null };
  }
  const issues: DiagnosticIssue[] = [];
  const record = readHttpRequestRecord(parseJson(body, issues), [], issues, CONTEXT);
  if (!record) {
    throwRequestError(issues);
  }
  assertHttpRequestFields(record, [], ['coverageVideoId'], issues, CONTEXT, 'Send only coverageVideoId.');
  const coverageVideoId = record.coverageVideoId ?? null;
  if (coverageVideoId !== null && typeof coverageVideoId !== 'string') {
    issues.push(createDiagnosticError('STUDIO_SERVER010', 'coverageVideoId must be a string or null.', { path: ['coverageVideoId'], context: CONTEXT }));
  }
  if (issues.length > 0) {
    throwRequestError(issues);
  }
  return { coverageVideoId: coverageVideoId as string | null };
}

function parseJson(body: string, issues: DiagnosticIssue[]): unknown {
  try {
    return JSON.parse(body);
  } catch {
    issues.push(createDiagnosticError('STUDIO_SERVER010', 'The request body must be JSON.', { path: [], context: CONTEXT }));
    throwRequestError(issues);
  }
}

function throwRequestError(issues: DiagnosticIssue[]): never {
  throw createStructuredError({
    code: 'STUDIO_SERVER010',
    message: 'Clip create request failed validation.',
    issues,
    suggestion: 'Send no body for a clip from the cut, or { "coverageVideoId": "<id>" } for a coverage video.',
  });
}
