import {
  buildDiagnosticResult,
  createDiagnosticError,
  createStructuredError,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';
import { assertHttpRequestFields, readHttpRequestRecord } from './request-validation.js';

const CONTEXT = 'staging document request';

/** A whole-document write: the document goes to Core unread. */
export interface VersionedDocumentRequest {
  expectedVersion: number | null;
  document: unknown;
}

/** Reads `{ expectedVersion, <field> }`. Core validates the document itself. */
export function readVersionedDocumentRequest(input: unknown, field: 'staging' | 'layout' | 'standIn'): VersionedDocumentRequest {
  const issues: DiagnosticIssue[] = [];
  const record = readHttpRequestRecord(input, [], issues, CONTEXT);
  if (!record) {
    throwRequestError(issues);
  }
  assertHttpRequestFields(record, [], ['expectedVersion', field], issues, CONTEXT, `Send expectedVersion and ${field}.`);
  const version = record.expectedVersion;
  if (version !== null && !(typeof version === 'number' && Number.isSafeInteger(version) && version >= 1)) {
    issues.push(createDiagnosticError('STUDIO_SERVER370', 'expectedVersion must be null or a positive whole number.', { path: ['expectedVersion'], context: CONTEXT }));
  }
  if (!(field in record)) {
    issues.push(createDiagnosticError('STUDIO_SERVER370', `${field} is required.`, { path: [field], context: CONTEXT }));
  }
  const result = buildDiagnosticResult(issues);
  if (!result.valid) {
    throwRequestError(result.issues);
  }
  return { expectedVersion: version as number | null, document: record[field] };
}

/** Reads a recording upload: the MP4 body and the fingerprint it was rendered from. */
export function readStagingRecordingRequest(input: { resolvedHash: string | undefined; video: ArrayBuffer }): { resolvedHash: string; video: Uint8Array } {
  const issues: DiagnosticIssue[] = [];
  if (!input.resolvedHash || !/^[0-9a-f]{64}$/.test(input.resolvedHash)) {
    issues.push(createDiagnosticError('STUDIO_SERVER371', 'X-Renku-Staging-Hash must carry the staging fingerprint.', { path: ['headers', 'X-Renku-Staging-Hash'], context: CONTEXT }));
  }
  if (input.video.byteLength === 0) {
    issues.push(createDiagnosticError('STUDIO_SERVER371', 'The recording body is empty.', { path: ['body'], context: CONTEXT }));
  }
  if (issues.length > 0) {
    throwRequestError(issues);
  }
  return { resolvedHash: input.resolvedHash as string, video: new Uint8Array(input.video) };
}

function throwRequestError(issues: DiagnosticIssue[]): never {
  throw createStructuredError({
    code: 'STUDIO_SERVER372',
    message: 'Staging request failed validation.',
    issues,
    suggestion: 'Reload the Staging tab and try again.',
  });
}
