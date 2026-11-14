import { StructuredError } from '@gorenku/studio-diagnostics';

/** Storage API failures, each with the HTTP status the Saver acts on. */
export class StorageApiError extends StructuredError {
  constructor(readonly status: number, code: string, message: string, suggestion?: string) {
    super({ code, message, suggestion });
  }
}

export function invalidStorageRequest(message: string): StorageApiError {
  return new StorageApiError(400, 'FRONT_DOOR_STORAGE_REQUEST_INVALID', message);
}

export function storageObjectMissing(what: string): StorageApiError {
  return new StorageApiError(404, 'FRONT_DOOR_STORAGE_NOT_FOUND', `${what} is not in storage.`);
}
