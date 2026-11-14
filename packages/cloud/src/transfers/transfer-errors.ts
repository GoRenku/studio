import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';

/** `renku cloud upload` of a name the account's Projects use. */
export function projectTransferTargetExists(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS',
    message: `Your Renku Cloud account already has a Project named ${projectName}.`,
    issues: [createDiagnosticError('CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS', `Project name is in use: ${projectName}`, { path: ['projectName'] })],
    suggestion: 'Delete that Project in Renku Cloud first, or upload this one under another name.',
  });
}

/** A name a transfer holds, which nothing else may take until it finishes. */
export function projectTransferInProgress(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_IN_PROGRESS',
    message: `A Project named ${projectName} is on its way in from renku cloud upload and has not arrived yet.`,
    suggestion: `Run renku cloud upload --project ${projectName} again on the computer it comes from to finish it.`,
  });
}

/** A transfer step for a name that has no transfer running. */
export function projectTransferNotFound(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_NOT_FOUND',
    message: `No upload of ${projectName} is running.`,
    suggestion: `Start it with renku cloud upload --project ${projectName}.`,
  });
}

/** A transfer request whose content is not what the protocol says. */
export function projectTransferInvalid(message: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_INVALID',
    message,
    suggestion: 'Use renku cloud upload and renku cloud download from Renku of the same version as Renku Cloud.',
  });
}

/** The two sides run different Project schemas; the message says which side to update. */
export function projectTransferSchemaMismatch(message: string, suggestion: string): StructuredError {
  return new StructuredError({ code: 'CLOUD_PROJECT_TRANSFER_SCHEMA_MISMATCH', message, suggestion });
}

/** The transfer's files are not all in Renku Cloud's storage yet. */
export function projectTransferBlobsMissing(missing: number): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_BLOBS_MISSING',
    message: `${missing} of the Project's files have not reached Renku Cloud's storage.`,
    suggestion: 'Run renku cloud upload again; it sends only what is missing.',
  });
}

/** The rows sent do not make a consistent Project database. */
export function projectTransferRowsInvalid(message: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_ROWS_INVALID',
    message,
    suggestion: 'Check the Project on your computer with renku info show, then run renku cloud upload again.',
  });
}

/** An uploaded file content whose bytes are not the SHA-256 or size its link was made for. */
export function transferBlobMismatch(expected: { sha256: string; size: number }, received: { sha256: string; size: number }): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_TRANSFER_BLOB_MISMATCH',
    message: `The bytes sent are ${received.size} bytes with SHA-256 ${received.sha256}; this link expects ${expected.size} bytes with SHA-256 ${expected.sha256}.`,
    suggestion: 'The file changed while it was being sent. Run renku cloud upload again.',
  });
}
