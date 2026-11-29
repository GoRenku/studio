import { StructuredError } from '@gorenku/studio-diagnostics';

export const ACCOUNT_DOCUMENT_NOT_A_FILE = 'CORE_ACCOUNT_DOCUMENT_NOT_A_FILE' as const;

export function accountDocumentNameInvalid(name: string): StructuredError {
  return new StructuredError({
    code: 'CORE_ACCOUNT_DOCUMENT_NAME_INVALID',
    message: `${name} does not name an account document.`,
    suggestion: 'Name a personal model guide by the SHA-256 of its route identity, as 64 lowercase hex characters.',
  });
}

/** Something other than a document sits where a document belongs, such as a folder on this computer. */
export function accountDocumentNotAFile(location: string): StructuredError {
  return new StructuredError({
    code: ACCOUNT_DOCUMENT_NOT_A_FILE,
    message: `${location} exists but is not a file.`,
    suggestion: 'Move whatever is at that path aside, then try again.',
  });
}
