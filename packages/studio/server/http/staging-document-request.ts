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

/** One recorded video of one camera, as Core receives it. */
export interface StagingRecordingCoverageVideo {
  camera: string;
  startFrame: number;
  endFrame: number;
  video: Uint8Array;
}

/**
 * Reads a recording upload: the fingerprint it was rendered from, the cut
 * video, and the coverage videos listed in the `manifest` part. Only the
 * envelope is checked here; Core matches the videos to the staging.
 */
export async function readStagingRecordingRequest(input: { resolvedHash: string | undefined; form: FormData | null }): Promise<{
  resolvedHash: string;
  cutVideo: Uint8Array;
  coverageVideos: StagingRecordingCoverageVideo[];
}> {
  const issues: DiagnosticIssue[] = [];
  if (!input.resolvedHash || !/^[0-9a-f]{64}$/.test(input.resolvedHash)) {
    issues.push(createDiagnosticError('STUDIO_SERVER371', 'X-Renku-Staging-Hash must carry the staging fingerprint.', { path: ['headers', 'X-Renku-Staging-Hash'], context: CONTEXT }));
  }
  if (!input.form) {
    issues.push(createDiagnosticError('STUDIO_SERVER373', 'Send the recording as multipart form data.', { path: ['body'], context: CONTEXT }));
    throwRequestError(issues);
  }
  const manifest = readRecordingManifest(input.form.get('manifest'), issues);
  const cut = readVideoPart(input.form, 'cut', issues);
  const coverage = manifest.map((entry, index) => ({ entry, file: readVideoPart(input.form!, entry.part, issues, ['manifest', 'coverage', String(index), 'part']) }));
  if (issues.length > 0) {
    throwRequestError(issues);
  }
  return {
    resolvedHash: input.resolvedHash as string,
    cutVideo: new Uint8Array(await cut!.arrayBuffer()),
    coverageVideos: await Promise.all(coverage.map(async ({ entry, file }) => ({
      camera: entry.camera,
      startFrame: entry.startFrame,
      endFrame: entry.endFrame,
      video: new Uint8Array(await file!.arrayBuffer()),
    }))),
  };
}

interface RecordingManifestEntry {
  camera: string;
  startFrame: number;
  endFrame: number;
  part: string;
}

function readRecordingManifest(value: ReturnType<FormData['get']>, issues: DiagnosticIssue[]): RecordingManifestEntry[] {
  const invalid = (message: string, path: string[] = []) => {
    issues.push(createDiagnosticError('STUDIO_SERVER373', message, { path: ['manifest', ...path], context: CONTEXT }));
    return [];
  };
  if (typeof value !== 'string') {
    return invalid('The manifest part is required.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return invalid('The manifest must be JSON.');
  }
  const coverage = (parsed as { coverage?: unknown } | null)?.coverage;
  if (!Array.isArray(coverage)) {
    return invalid('The manifest must list coverage videos.', ['coverage']);
  }
  const frame = (field: unknown) => typeof field === 'number' && Number.isSafeInteger(field) && field >= 0;
  const entries = coverage.filter((entry, index): entry is RecordingManifestEntry => {
    const record = entry as Partial<RecordingManifestEntry> | null;
    const valid = typeof record?.camera === 'string' && typeof record.part === 'string' && record.part !== 'cut' && record.part !== 'manifest'
      && frame(record.startFrame) && frame(record.endFrame);
    if (!valid) {
      invalid('Each coverage video needs camera, startFrame, endFrame and part.', ['coverage', String(index)]);
    }
    return valid;
  });
  return entries.length === coverage.length ? entries : [];
}

function readVideoPart(form: FormData, name: string, issues: DiagnosticIssue[], path: string[] = [name]): Blob | null {
  const part = form.get(name);
  if (!(part instanceof Blob) || part.type !== 'video/mp4' || part.size === 0) {
    issues.push(createDiagnosticError('STUDIO_SERVER374', `Part ${name} must be a non-empty video/mp4 file.`, { path, context: CONTEXT }));
    return null;
  }
  return part;
}

function throwRequestError(issues: DiagnosticIssue[]): never {
  throw createStructuredError({
    code: 'STUDIO_SERVER372',
    message: 'Staging request failed validation.',
    issues,
    suggestion: 'Reload the Staging tab and try again.',
  });
}
